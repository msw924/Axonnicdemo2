# Scripts

Single-use and test scripts. Keeps the repo clean.

- `replay_pcap.py` — Optional: extract TCP payloads from pcap and run through frame parser (no device needed).
- `convert_data.py` — Optional: template to convert your data into CSV/NPY for `ml/dataset.py`; uses `AXONNIC_DATA_DIR`.
- `setup_training_demo.py` — One-off: create sample `rest.csv` and `fist.csv` in data dir for a quick train/export demo.
- `train_all_emg_models.py` — Run classical training, optionally MLP/CNN, then export chosen model to ONNX.
