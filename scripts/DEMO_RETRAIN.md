# Demo-day retrain (single user)

Run from project root with venv activated and deps installed (`pip install -r requirements.txt` or your env).

1. **Data quality**

   ```bash
   python scripts/emg_data_quality.py
   ```

2. **Model selection (80/20 by segment group)**

   ```bash
   AXONNIC_DATA_DIR=data/movement_labels AXONNIC_FEATURE_SET=full \
     python scripts/train_all_emg_models.py --mode selection --selection-split 0.2 --seed 42
   ```

   Inspect `models/eval_selection.json` and `models/comparison.json`. Pick `best_model` if acceptable.

3. **Final train on all data + export + version + activate**

   ```bash
   AXONNIC_DATA_DIR=data/movement_labels AXONNIC_FEATURE_SET=full \
     python scripts/train_all_emg_models.py --mode final-all-data --export-model rf --activate
   ```

   Replace `rf` with the chosen name from step 2.

4. **Live app**

   ```bash
   cd app-ts && npm run build && npm run dev
   ```

   Open Live page; use **Model selection** to validate/activate an artifact if needed.

Training stays terminal-only; the app loads ONNX from `models/` (or `models/active_model.json`).
