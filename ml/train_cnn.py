"""
Optional: Train a small 1D-CNN on raw windows (channels × time).
Input shape (batch, channels, window_samples). Export to movement_model_cnn.onnx with input_type "raw".
App-ts would need a second inference path to use this model.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

_project_root = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(_project_root))

from config.env import get_label_min_segment_samples, get_models_dir
from ml.dataset import get_data_dir, load_segment_records, windows_from_segment_records
from ml.features import window_to_array
from ml.train import _filter_records_to_consistent_channel_count, _recording_keys_for_group_id


def main() -> None:
    try:
        import torch
        import torch.nn as nn
        import numpy as np
    except ImportError:
        print("Install: pip install torch numpy", file=sys.stderr)
        sys.exit(1)

    data_dir = get_data_dir()
    if not data_dir.is_dir():
        print(f"Data dir not found: {data_dir}. Set AXONNIC_DATA_DIR or add data/.", file=sys.stderr)
        sys.exit(1)
    records = load_segment_records(data_dir)
    if not records:
        print("No segments loaded.", file=sys.stderr)
        sys.exit(1)

    records, canonical_channels, filter_stats = _filter_records_to_consistent_channel_count(records)
    if not records:
        print("No segments left after channel-count consistency filter.", file=sys.stderr)
        sys.exit(1)
    if filter_stats.get("dropped"):
        print(
            f"WARNING: dropped {filter_stats['dropped']} segments with non-{canonical_channels} channels "
            f"(channel-count histogram: {filter_stats.get('counts')})",
            file=sys.stderr,
        )

    window_samples = get_label_min_segment_samples()
    step_env = os.environ.get("AXONNIC_TRAIN_WINDOW_STEP", "").strip()
    step_samples = int(step_env) if step_env.isdigit() else 128
    windows = list(windows_from_segment_records(records, window_samples, step_samples))
    if not windows:
        sys.exit(1)

    # Raw windows: (N, C, T)
    def to_array(w2d):
        arr = window_to_array(w2d)
        if arr.ndim == 2 and arr.shape[0] < arr.shape[1]:
            arr = arr.T
        return arr
    X_list = [to_array(w) for w, _, _ in windows]
    y_list = [label for _, label, _ in windows]
    group_id_to_recording_key: dict[str, str] = {}
    for r in records:
        if not r.group_id or not r.recording_key:
            continue
        group_id_to_recording_key.setdefault(r.group_id, r.recording_key)
    groups = [group_id_to_recording_key.get(g, g) for _, _, g in windows]
    n_channels = X_list[0].shape[0]
    classes = sorted(set(y_list))
    class_to_idx = {c: i for i, c in enumerate(classes)}
    y_idx = [class_to_idx[l] for l in y_list]

    from sklearn.model_selection import GroupShuffleSplit

    X_arr = np.stack(X_list).astype(np.float32)
    y_arr = np.array(y_idx)
    groups_arr = np.array(groups)
    gss = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=42)
    train_idx, val_idx = next(gss.split(X_arr, y_arr, groups_arr))
    X_train, X_val = X_arr[train_idx], X_arr[val_idx]
    y_train, y_val = y_arr[train_idx], y_arr[val_idx]
    train_groups = set(groups_arr[train_idx].tolist())
    val_groups = set(groups_arr[val_idx].tolist())
    overlap = train_groups & val_groups
    if overlap:
        print(f"ERROR: group leakage detected: {overlap}", file=sys.stderr)
        sys.exit(1)
    group_to_recordings: dict[str, set[str]] = {}
    for r in records:
        if not r.group_id or not r.recording_key:
            continue
        group_to_recordings.setdefault(r.group_id, set()).add(r.recording_key)
    train_rec_keys: set[str] = set()
    val_rec_keys: set[str] = set()
    for g in train_groups:
        train_rec_keys |= _recording_keys_for_group_id(g, group_to_recordings)
    for g in val_groups:
        val_rec_keys |= _recording_keys_for_group_id(g, group_to_recordings)
    recording_key_overlap = sorted(train_rec_keys & val_rec_keys)
    if recording_key_overlap:
        print(
            "ERROR: session leakage detected: same recording_key in train and val: "
            f"{recording_key_overlap}",
            file=sys.stderr,
        )
        sys.exit(1)
    n_classes = len(classes)

    class Small1DCNN(nn.Module):
        def __init__(self, C: int, T: int, n_out: int):
            super().__init__()
            self.conv = nn.Sequential(
                nn.Conv1d(C, 16, 7, padding=3),
                nn.ReLU(),
                nn.MaxPool1d(2),
                nn.Conv1d(16, 32, 5, padding=2),
                nn.ReLU(),
                nn.AdaptiveAvgPool1d(1),
            )
            self.fc = nn.Linear(32, n_out)

        def forward(self, x):
            # x: (B, C, T)
            h = self.conv(x)
            h = h.squeeze(-1)
            return self.fc(h)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = Small1DCNN(n_channels, window_samples, n_classes).to(device)
    opt = torch.optim.Adam(model.parameters(), lr=1e-3)
    criterion = nn.CrossEntropyLoss()

    X_t = torch.from_numpy(X_train).to(device)
    y_t = torch.from_numpy(y_train).long().to(device)
    X_v = torch.from_numpy(X_val).to(device)
    y_v = torch.from_numpy(y_val).long().to(device)

    for _ in range(80):
        model.train()
        opt.zero_grad()
        logits = model(X_t)
        loss = criterion(logits, y_t)
        loss.backward()
        opt.step()

    model.eval()
    with torch.no_grad():
        pred = model(X_v).argmax(dim=1)
        acc = (pred == y_v).float().mean().item()
    print(f"CNN val accuracy: {acc:.4f}  input_shape=({n_channels}, {window_samples})  n_classes={n_classes}")

    out_dir = get_models_dir()
    out_dir.mkdir(parents=True, exist_ok=True)
    torch.save(model.state_dict(), out_dir / "movement_model_cnn.pt")
    meta = {
        "classes": classes,
        "window_samples": window_samples,
        "step_samples": step_samples,
        "input_type": "raw",
        "n_channels": n_channels,
        "n_classes": n_classes,
    }
    meta_cnn_path = out_dir / "movement_model_cnn_meta.json"
    meta_cnn_path.write_text(json.dumps(meta, indent=2))

    onnx_cnn_path = out_dir / "movement_model_cnn.onnx"
    dummy = torch.zeros(1, n_channels, window_samples, device=device)
    torch.onnx.export(
        model,
        dummy,
        str(onnx_cnn_path),
        input_names=["float_input"],
        output_names=["output"],
        dynamic_axes={"float_input": {0: "batch"}, "output": {0: "batch"}},
        opset_version=14,
    )
    print(f"Saved {out_dir / 'movement_model_cnn.pt'}  {meta_cnn_path}  {onnx_cnn_path}")
    print("Note: App-ts needs a second inference path (raw buffer -> ONNX) to use this model.")


if __name__ == "__main__":
    main()
