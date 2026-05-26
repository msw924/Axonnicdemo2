"""
Train movement models on existing labeled data. Saves one joblib per model to models/.
Uses feature set and paths from config (AXONNIC_FEATURE_SET, AXONNIC_MODELS_DIR, AXONNIC_DATA_DIR).

Modes:
  selection (default): 80/20 GroupShuffleSplit grouped by recording session when possible (reduces session leakage).
  final-all-data: train on all windows after a winner is chosen (use --models to limit).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

_project_root = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(_project_root))

from config.env import get_feature_set, get_label_min_segment_samples, get_models_dir
from ml.dataset import get_data_dir, load_segment_records, windows_from_segment_records
from ml.features import extract_features, get_feature_set_and_names
from ml.models_registry import get_classical_models


# Default acceptance thresholds (demo plan); training warns if not met.
DEFAULT_MACRO_F1_MIN = 0.85
DEFAULT_RECALL_MIN = 0.75
DEFAULT_RECALL_HARD_MIN = 0.65
_PAPI_REC_RE = re.compile(r"(PaPi\d+_\d+)")


def _recording_keys_for_group_id(group_id: str, group_to_recordings: dict[str, set[str]]) -> set[str]:
    keys = set(group_to_recordings.get(group_id, set()))
    m = _PAPI_REC_RE.search(group_id)
    if m:
        keys.add(m.group(1))
    return keys


def _parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Train EMG movement classifiers")
    p.add_argument(
        "--mode",
        choices=("selection", "final-all-data"),
        default="selection",
        help="selection: group holdout eval; final-all-data: fit on all data",
    )
    p.add_argument("--selection-split", type=float, default=0.2, help="Validation fraction of groups")
    p.add_argument("--seed", type=int, default=42, help="Random seed for group split")
    p.add_argument(
        "--step-samples",
        type=int,
        default=128,
        help="Sliding window step (env AXONNIC_TRAIN_WINDOW_STEP overrides if set)",
    )
    p.add_argument(
        "--models",
        type=str,
        default="",
        help="Comma-separated model names to train in final mode (default: all)",
    )
    p.add_argument("--skip-threshold-check", action="store_true", help="Do not warn on metric thresholds")
    return p.parse_args()


def _apply_class_weights(models: dict) -> None:
    """Balance classes for tree/SVM where supported."""
    for name, m in models.items():
        if not hasattr(m, "set_params"):
            continue
        try:
            if name.startswith("svm") or name == "rf":
                m.set_params(class_weight="balanced")
        except (ValueError, TypeError):
            pass


def _filter_records_to_consistent_channel_count(records):
    """
    Drop segments whose channel count doesn't match the majority layout.

    Mixed layouts (e.g. 8-channel CSVs alongside 32-channel EMG exports) cannot be
    stacked into a single X matrix and will crash training or silently distort splits.
    """
    from collections import Counter

    def _emg_channel_count_for_record(r) -> int:
        """
        Return a positive channel count for usable EMG segments, else -1.

        CSV segments are already expanded to (channels x time) lists.
        NPY segments may be mis-oriented in memory; use the file shape when possible.
        """
        p = r.source_path
        if isinstance(p, Path) and p.suffix.lower() == ".npy":
            try:
                import numpy as np

                arr = np.load(p, mmap_mode="r")
                if arr.ndim != 2:
                    return -1
                a0, a1 = int(arr.shape[0]), int(arr.shape[1])
                # Prefer the smaller axis as channel count when one axis looks like "many time samples".
                if a0 <= 128 and a1 > a0 * 4:
                    return a0
                if a1 <= 128 and a0 > a1 * 4:
                    return a1
                return min(a0, a1)
            except Exception:
                return -1

        samples = r.samples
        if not samples:
            return 0
        nonempty = [ch for ch in samples if ch]
        if not nonempty:
            return 0
        lens = sorted({len(ch) for ch in nonempty})
        max_len = max(lens)
        min_len = min(lens)
        if len(nonempty) > 128:
            return -1
        if min_len != max_len:
            # Ragged channels are unusable for windowing/features here.
            return -1
        if max_len < 32:
            return -1
        return len(nonempty)

    counts = []
    for r in records:
        ch = _emg_channel_count_for_record(r)
        counts.append(ch)
    ctr = Counter(counts)
    if not ctr:
        return records, None, {}
    usable = {k: v for k, v in ctr.items() if k > 0}
    if not usable:
        return records, None, {"dropped": 0, "counts": dict(ctr)}
    canonical = max(usable.items(), key=lambda kv: (kv[1], kv[0]))[0]
    kept = [r for r in records if _emg_channel_count_for_record(r) == canonical]
    dropped = len(records) - len(kept)
    return kept, canonical, {"dropped": dropped, "counts": dict(ctr)}


def main() -> None:
    import os

    args = _parse_args()
    step_env = os.environ.get("AXONNIC_TRAIN_WINDOW_STEP", "").strip()
    step_samples = int(step_env) if step_env.isdigit() else args.step_samples

    data_dir = get_data_dir()
    if not data_dir.is_dir():
        print(f"Data dir not found: {data_dir}. Put your labeled data there or set AXONNIC_DATA_DIR.", file=sys.stderr)
        sys.exit(1)

    records = load_segment_records(data_dir)
    if not records:
        print("No segments loaded. Add CSV or NPY files under data/ (with labels).", file=sys.stderr)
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

    import numpy as np

    window_samples = get_label_min_segment_samples()

    # Build X, y, groups entirely in numpy — never materialise Python list-of-lists for windows.
    group_id_to_recording_key: dict[str, str] = {}
    for r in records:
        if not r.group_id or not r.recording_key:
            continue
        group_id_to_recording_key.setdefault(r.group_id, r.recording_key)

    X_rows: list[np.ndarray] = []
    y: list[str] = []
    groups: list[str] = []
    num_channels = 0

    print(f"Windowing + extracting features ({window_samples}-sample windows, step {step_samples})...")
    for rec in records:
        if not rec.samples or not rec.samples[0]:
            continue
        # Convert segment to numpy array (channels × samples) once per segment
        arr = np.asarray(rec.samples, dtype=np.float32)   # (C, T)
        C, T = arr.shape
        if num_channels == 0:
            num_channels = C
        n_windows = (T - window_samples) // step_samples + 1
        if n_windows <= 0:
            continue
        grp = group_id_to_recording_key.get(rec.group_id, rec.group_id)
        for i in range(n_windows):
            start = i * step_samples
            win = arr[:, start : start + window_samples]   # (C, window_samples)
            means = win.mean(axis=1)
            rms   = win.std(axis=1)
            mins  = win.min(axis=1)
            maxs  = win.max(axis=1)
            # Feature order: [ch0_mean, ch0_rms, ch0_min, ch0_max, ch1_mean, ...]
            feat  = np.stack([means, rms, mins, maxs], axis=1).ravel()
            X_rows.append(feat)
            y.append(rec.label)
            groups.append(grp)

    if not X_rows:
        print("No windows produced. Check segment length >= window_samples.", file=sys.stderr)
        sys.exit(1)

    # Training always uses primary features (mean, rms, min, max per channel).
    # If you add full-feature extraction here, update app-ts/src/features.ts to match.
    feature_set = "primary"
    print(f"  {len(X_rows)} windows, {X_rows[0].shape[0]} features each ({feature_set})")
    from ml.features.primary import primary_feature_names
    feature_names = primary_feature_names(num_channels)

    classes = sorted(set(y))
    class_to_idx = {c: i for i, c in enumerate(classes)}
    y_idx = [class_to_idx[lab] for lab in y]

    try:
        from sklearn.metrics import (
            accuracy_score,
            classification_report,
            confusion_matrix,
            f1_score,
        )
        from sklearn.model_selection import GroupShuffleSplit
    except ImportError:
        print("Install: pip install numpy scikit-learn", file=sys.stderr)
        sys.exit(1)

    X_arr = np.stack(X_rows).astype(np.float32)
    y_arr = np.asarray(y_idx)
    groups_arr = np.asarray(groups)

    out_dir = get_models_dir()
    out_dir.mkdir(parents=True, exist_ok=True)
    meta_path = out_dir / "movement_model_meta.json"
    n_features = X_arr.shape[1]

    meta = {
        "classes": classes,
        "class_to_idx": class_to_idx,
        "window_samples": window_samples,
        "step_samples": step_samples,
        "feature_set": feature_set,
        "n_features": n_features,
        "num_channels": num_channels,
        "feature_names": feature_names,
        "channel_layout": "columns_are_channels_rows_are_time",
    }

    models = get_classical_models()
    _apply_class_weights(models)

    if args.mode == "selection":
        gss = GroupShuffleSplit(n_splits=1, test_size=args.selection_split, random_state=args.seed)
        train_idx, val_idx = next(gss.split(X_arr, y_arr, groups_arr))
        X_train, X_val = X_arr[train_idx], X_arr[val_idx]
        y_train, y_val = y_arr[train_idx], y_arr[val_idx]
        train_groups = set(groups_arr[train_idx].tolist())
        val_groups = set(groups_arr[val_idx].tolist())
        overlap = train_groups & val_groups
        group_to_recordings: dict[str, set[str]] = {}
        for r in records:
            if not r.group_id:
                continue
            if not r.recording_key:
                continue
            group_to_recordings.setdefault(r.group_id, set()).add(r.recording_key)
        train_rec_keys: set[str] = set()
        val_rec_keys: set[str] = set()
        for g in train_groups:
            train_rec_keys |= _recording_keys_for_group_id(g, group_to_recordings)
        for g in val_groups:
            val_rec_keys |= _recording_keys_for_group_id(g, group_to_recordings)
        recording_key_overlap = sorted(train_rec_keys & val_rec_keys)
        if overlap:
            print(f"ERROR: group leakage detected: {overlap}", file=sys.stderr)
            sys.exit(1)
        if recording_key_overlap:
            print(
                "ERROR: session leakage detected: same recording_key in train and val: "
                f"{recording_key_overlap}",
                file=sys.stderr,
            )
            sys.exit(1)

        results: list[dict] = []
        best_name = None
        best_macro = -1.0

        if X_train.shape[0] < 5 and "knn" in models:
            from sklearn.neighbors import KNeighborsClassifier

            models["knn"] = KNeighborsClassifier(
                n_neighbors=max(1, min(3, X_train.shape[0] - 1)), weights="distance"
            )

        import joblib

        for name, model in models.items():
            model.fit(X_train, y_train)
            y_pred = model.predict(X_val)
            acc = accuracy_score(y_val, y_pred)
            macro_f1 = f1_score(y_val, y_pred, average="macro", zero_division=0)
            weighted_f1 = f1_score(y_val, y_pred, average="weighted", zero_division=0)
            report = classification_report(
                y_val,
                y_pred,
                labels=list(range(len(classes))),
                target_names=classes,
                output_dict=True,
                zero_division=0,
            )
            cm = confusion_matrix(y_val, y_pred, labels=list(range(len(classes)))).tolist()
            results.append(
                {
                    "model": name,
                    "accuracy": acc,
                    "macro_f1": macro_f1,
                    "f1_weighted": weighted_f1,
                    "classification_report": report,
                    "confusion_matrix": cm,
                }
            )
            if macro_f1 > best_macro:
                best_macro = macro_f1
                best_name = name
            model_path = out_dir / f"movement_model_{name}.joblib"
            joblib.dump(model, model_path)
            print(f"  {name}: acc={acc:.4f} macro_f1={macro_f1:.4f} weighted_f1={weighted_f1:.4f} -> {model_path.name}")

        meta["best_model"] = best_name or "rf"
        meta["train_mode"] = "selection"
        meta["selection_split"] = args.selection_split
        meta["random_seed"] = args.seed
        meta_path.write_text(json.dumps(meta, indent=2))
        comparison_path = out_dir / "comparison.json"
        comparison_path.write_text(json.dumps(results, indent=2))

        eval_payload = {
            "selection_groups_train": sorted(train_groups),
            "selection_groups_val": sorted(val_groups),
            "random_seed": args.seed,
            "selection_split": args.selection_split,
            "results": results,
            "best_model": meta["best_model"],
            "thresholds": {
                "macro_f1_min": DEFAULT_MACRO_F1_MIN,
                "recall_min": DEFAULT_RECALL_MIN,
                "recall_hard_min": DEFAULT_RECALL_HARD_MIN,
            },
        }
        eval_path = out_dir / "eval_selection.json"
        eval_path.write_text(json.dumps(eval_payload, indent=2))

        if not args.skip_threshold_check and best_name:
            br = next(r for r in results if r["model"] == best_name)
            rep = br["classification_report"]
            warns: list[str] = []
            if br["macro_f1"] < DEFAULT_MACRO_F1_MIN:
                warns.append(
                    f"macro_f1={br['macro_f1']:.3f} < {DEFAULT_MACRO_F1_MIN} (target)"
                )
            for c in classes:
                rec = float(rep.get(c, {}).get("recall", 0.0))
                if rec < DEFAULT_RECALL_HARD_MIN:
                    warns.append(f"class {c!r} recall={rec:.3f} < {DEFAULT_RECALL_HARD_MIN}")
                elif rec < DEFAULT_RECALL_MIN:
                    warns.append(f"class {c!r} recall={rec:.3f} < {DEFAULT_RECALL_MIN}")
            for w in warns:
                print(f"WARNING: {w}", file=sys.stderr)

        print(f"\nBest: {meta['best_model']} (macro_f1={best_macro:.4f})")
        print(f"Meta: {meta_path}  Comparison: {comparison_path}  Eval: {eval_path}")

    else:
        # final-all-data
        want = {s.strip() for s in args.models.split(",") if s.strip()}
        import joblib

        meta_ref = meta_path if meta_path.is_file() else None
        best_from_meta = None
        if meta_ref:
            try:
                prev = json.loads(meta_path.read_text())
                best_from_meta = prev.get("best_model")
            except (json.JSONDecodeError, OSError):
                pass

        to_train = list(models.keys())
        if want:
            to_train = [n for n in to_train if n in want]
        elif best_from_meta and best_from_meta in models:
            to_train = [best_from_meta]

        if not to_train:
            print("No models to train in final mode.", file=sys.stderr)
            sys.exit(1)

        X_all, y_all = X_arr, y_arr
        if X_all.shape[0] < 5 and "knn" in to_train and "knn" in models:
            from sklearn.neighbors import KNeighborsClassifier

            models["knn"] = KNeighborsClassifier(
                n_neighbors=max(1, min(3, X_all.shape[0] - 1)), weights="distance"
            )

        results: list[dict] = []
        for name in to_train:
            model = models[name]
            model.fit(X_all, y_all)
            model_path = out_dir / f"movement_model_{name}.joblib"
            joblib.dump(model, model_path)
            results.append({"model": name, "trained_samples": int(X_all.shape[0])})
            print(f"  {name}: final fit on n={X_all.shape[0]} -> {model_path.name}")

        pick = best_from_meta if best_from_meta in to_train else to_train[0]
        meta["best_model"] = pick
        meta["train_mode"] = "final-all-data"
        meta["trained_on_all_data"] = True
        meta["final_models_trained"] = to_train
        meta_path.write_text(json.dumps(meta, indent=2))
        comparison_path = out_dir / "comparison_final.json"
        comparison_path.write_text(json.dumps(results, indent=2))
        print(f"\nFinal meta best_model={pick}  Meta: {meta_path}")


if __name__ == "__main__":
    main()
