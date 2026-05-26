"""
Train a small PyTorch MLP on the same feature pipeline as classical models.
Uses same data, split (seed 42), and feature set. Saves movement_model_mlp.pt and can export to ONNX.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

_project_root = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(_project_root))

from config.env import get_feature_set, get_label_min_segment_samples, get_models_dir
from ml.dataset import get_data_dir, load_segment_records, windows_from_segment_records
from ml.features import extract_features, get_feature_set_and_names
from ml.train import _filter_records_to_consistent_channel_count, _recording_keys_for_group_id


def main() -> None:
    try:
        import torch
        import torch.nn as nn
    except ImportError:
        print("Install: pip install torch", file=sys.stderr)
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

    feature_set = get_feature_set()
    X = [extract_features(w, feature_set=feature_set) for w, _, _ in windows]
    y = [label for _, label, _ in windows]
    group_id_to_recording_key: dict[str, str] = {}
    for r in records:
        if not r.group_id or not r.recording_key:
            continue
        group_id_to_recording_key.setdefault(r.group_id, r.recording_key)
    groups = [group_id_to_recording_key.get(g, g) for _, _, g in windows]
    num_channels = len([ch for ch in windows[0][0] if ch]) if windows and windows[0][0] else 1
    _, _ = get_feature_set_and_names(num_channels)

    classes = sorted(set(y))
    class_to_idx = {c: i for i, c in enumerate(classes)}
    y_idx = [class_to_idx[l] for l in y]

    import numpy as np
    from sklearn.model_selection import GroupShuffleSplit

    X_arr = np.array(X, dtype=np.float32)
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
    n_features = X_arr.shape[1]
    n_classes = len(classes)

    class MLP(nn.Module):
        def __init__(self, n_in: int, n_out: int, hidden: tuple = (64, 32)):
            super().__init__()
            layers = []
            prev = n_in
            for h in hidden:
                layers.append(nn.Linear(prev, h))
                layers.append(nn.ReLU())
                prev = h
            layers.append(nn.Linear(prev, n_out))
            self.net = nn.Sequential(*layers)

        def forward(self, x):
            return self.net(x)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = MLP(n_features, n_classes, hidden=(64, 32)).to(device)
    opt = torch.optim.Adam(model.parameters(), lr=1e-3)
    criterion = nn.CrossEntropyLoss()

    X_t = torch.from_numpy(X_train).to(device)
    y_t = torch.from_numpy(y_train).long().to(device)
    X_v = torch.from_numpy(X_val).to(device)
    y_v = torch.from_numpy(y_val).long().to(device)

    for _ in range(100):
        model.train()
        opt.zero_grad()
        logits = model(X_t)
        loss = criterion(logits, y_t)
        loss.backward()
        opt.step()

    model.eval()
    with torch.no_grad():
        logits = model(X_v)
        pred = logits.argmax(dim=1)
        acc = (pred == y_v).float().mean().item()
    print(f"MLP val accuracy: {acc:.4f}  n_features={n_features}  n_classes={n_classes}")

    out_dir = get_models_dir()
    out_dir.mkdir(parents=True, exist_ok=True)
    pt_path = out_dir / "movement_model_mlp.pt"
    meta_path = out_dir / "movement_model_meta.json"
    meta = {
        "classes": classes,
        "window_samples": window_samples,
        "step_samples": step_samples,
        "feature_set": feature_set,
        "n_features": n_features,
        "num_channels": num_channels,
    }
    if meta_path.is_file():
        meta.update(json.loads(meta_path.read_text()))
    meta_path.write_text(json.dumps(meta, indent=2))
    torch.save(model.state_dict(), pt_path)
    print(f"Saved {pt_path}")

    # Export ONNX
    onnx_path = out_dir / "movement_model_mlp.onnx"
    dummy = torch.zeros(1, n_features, device=device)
    torch.onnx.export(
        model,
        dummy,
        str(onnx_path),
        input_names=["float_input"],
        output_names=["output"],
        dynamic_axes={"float_input": {0: "batch"}, "output": {0: "batch"}},
        opset_version=14,
    )
    print(f"Exported ONNX -> {onnx_path}")


if __name__ == "__main__":
    main()
