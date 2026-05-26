"""
Registry of classical sklearn (and optional XGBoost) models for EMG classification.
"""

from __future__ import annotations

from typing import Any


def get_classical_models() -> dict[str, Any]:
    """
    Return dict of name -> sklearn (or XGBoost) estimator for training and comparison.
    Hyperparameters chosen for EMG literature compatibility.
    """
    from sklearn.ensemble import RandomForestClassifier, GradientBoostingClassifier
    from sklearn.svm import SVC
    from sklearn.discriminant_analysis import LinearDiscriminantAnalysis
    from sklearn.neighbors import KNeighborsClassifier

    models: dict[str, Any] = {
        "rf": RandomForestClassifier(n_estimators=128, max_depth=12, random_state=42, n_jobs=-1),
        "svm_linear": SVC(kernel="linear", C=1.0, random_state=42),
        "svm_rbf": SVC(kernel="rbf", C=10.0, gamma="scale", random_state=42),
        "lda": LinearDiscriminantAnalysis(solver="svd"),
        "gb": GradientBoostingClassifier(n_estimators=100, max_depth=5, random_state=42),
        "knn": KNeighborsClassifier(n_neighbors=5, weights="distance", n_jobs=-1),
    }
    try:
        import xgboost as xgb
        models["xgb"] = xgb.XGBClassifier(n_estimators=64, max_depth=5, random_state=42)
    except ImportError:
        pass
    return models
