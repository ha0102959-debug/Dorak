#!/usr/bin/env python3
"""
Dorak AI — Custom ML Model Trainer (Zero External Dependencies)
Trains two Multinomial Logistic Regression models on TF-IDF (Word + Char N-grams):
  1) Intent Classifier (13 intents)
  2) Medical Specialty Classifier (9 specialties)

Exports:
  - js/dorak-model.js         (Ready for GitHub Pages & file:// in-browser inference)
  - training/dorak-model.json (Pure JSON for backend engineer / API integration)
"""

import json
import math
import os
import random
import re
from collections import Counter, defaultdict

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATASET_PATH = os.path.join(ROOT_DIR, "training", "dataset.json")
EXTRA_DATASET_PATH = os.path.join(ROOT_DIR, "training", "dataset_extra.json")

# Feature weighting (exported to the model so JS inference matches exactly)
FEATURE_BOOST = {"w": 1.0, "b": 0.8, "c": 0.85}

# Egyptian / English filler phrases used for training-time augmentation
AUG_PREFIXES = ["لو سمحت", "يا دكتور", "ممكن", "بقولك", "please"]
EXPORT_JSON_PATH = os.path.join(ROOT_DIR, "training", "dorak-model.json")
EXPORT_JS_PATH = os.path.join(ROOT_DIR, "js", "dorak-model.js")


# =========================================================================
# 1. Text Normalization & Feature Extraction (Matches js/ml-engine.js 1:1)
# =========================================================================
AR_DIACRITICS_RE = re.compile(r"[\u064B-\u065F\u0670]")
ALEF_RE = re.compile(r"[أإآٱ]")
CLEAN_RE = re.compile(r"[^\u0600-\u06FFa-z0-9\s]")
SPACE_RE = re.compile(r"\s+")


def normalize_text(text: str) -> str:
    s = (text or "").lower()
    s = AR_DIACRITICS_RE.sub("", s)
    s = ALEF_RE.sub("ا", s)
    s = s.replace("ة", "ه").replace("ى", "ي")
    s = CLEAN_RE.sub(" ", s)
    s = SPACE_RE.sub(" ", s).strip()
    return s


def extract_features(norm_text: str) -> list[str]:
    """Extract word unigrams, word bigrams, and character 3-4 grams."""
    if not norm_text:
        return []
    words = norm_text.split(" ")
    feats = []

    # Word unigrams (weighted strongly by prefixing w:)
    for w in words:
        if len(w) >= 2:
            feats.append(f"w:{w}")

    # Word bigrams
    for i in range(len(words) - 1):
        if len(words[i]) >= 2 and len(words[i + 1]) >= 2:
            feats.append(f"b:{words[i]}_{words[i + 1]}")

    # Character n-grams (3 & 4) per word for Arabic morphology & typo tolerance
    for w in words:
        if len(w) >= 3:
            padded = f"<{w}>"
            for n in (3, 4):
                if len(padded) >= n:
                    for i in range(len(padded) - n + 1):
                        feats.append(f"c:{padded[i:i + n]}")

    return feats


# =========================================================================
# 2. Sparse TF-IDF Vectorizer
# =========================================================================
class SparseTfidfVectorizer:
    def __init__(self, min_df: int = 1, max_features: int = 2200):
        self.min_df = min_df
        self.max_features = max_features
        self.vocab: dict[str, int] = {}
        self.idf: list[float] = []

    def fit(self, texts: list[str]) -> "SparseTfidfVectorizer":
        n_docs = len(texts)
        df = Counter()
        for t in texts:
            feats = set(extract_features(normalize_text(t)))
            for f in feats:
                df[f] += 1

        filtered = [
            (f, count)
            for f, count in df.items()
            if count >= self.min_df and count <= max(2, int(n_docs * 0.6))
        ]
        # Features shared across samples generalize best: rank by document frequency
        filtered.sort(key=lambda item: (-item[1], item[0]))
        selected = filtered[: self.max_features]

        self.vocab = {f: idx for idx, (f, _) in enumerate(selected)}
        self.idf = [
            math.log((1.0 + n_docs) / (1.0 + count)) + 1.0
            for _, count in selected
        ]
        return self

    def transform_one(self, text: str) -> dict[int, float]:
        feats = extract_features(normalize_text(text))
        counts = Counter(feats)
        vec: dict[int, float] = {}
        norm_sq = 0.0
        for f, c in counts.items():
            idx = self.vocab.get(f)
            if idx is not None:
                # Sublinear TF * IDF, with slight boost for word features
                tf = 1.0 + math.log(c)
                boost = FEATURE_BOOST[f[0]]
                val = tf * self.idf[idx] * boost
                vec[idx] = val
                norm_sq += val * val
        if norm_sq > 0:
            inv_norm = 1.0 / math.sqrt(norm_sq)
            for idx in vec:
                vec[idx] *= inv_norm
        return vec

    def transform(self, texts: list[str]) -> list[dict[int, float]]:
        return [self.transform_one(t) for t in texts]


# =========================================================================
# 3. Multinomial Logistic Regression (Softmax + L2 + Momentum SGD)
# =========================================================================
class MultinomialLogisticRegression:
    def __init__(self, n_classes: int, n_features: int, lr: float = 0.5, l2: float = 2e-4, epochs: int = 40, seed: int = 42):
        self.n_classes = n_classes
        self.n_features = n_features
        self.lr = lr
        self.l2 = l2
        self.epochs = epochs
        self.seed = seed
        self.weights = [[0.0] * n_features for _ in range(n_classes)]
        self.bias = [0.0] * n_classes

    @staticmethod
    def _softmax(logits: list[float]) -> list[float]:
        m = max(logits)
        exps = [math.exp(x - m) for x in logits]
        s = sum(exps)
        return [e / s for e in exps]

    def predict_proba_one(self, x: dict[int, float]) -> list[float]:
        logits = []
        for c in range(self.n_classes):
            w = self.weights[c]
            score = self.bias[c]
            for idx, val in x.items():
                score += w[idx] * val
            logits.append(score)
        return self._softmax(logits)

    def predict_one(self, x: dict[int, float]) -> int:
        probs = self.predict_proba_one(x)
        return max(range(self.n_classes), key=lambda i: probs[i])

    def fit(self, X: list[dict[int, float]], y: list[int]) -> "MultinomialLogisticRegression":
        rng = random.Random(self.seed)
        indices = list(range(len(X)))

        # Class weights to balance classes with fewer samples
        class_counts = Counter(y)
        total = len(y)
        class_weight = {
            c: total / (self.n_classes * max(1, class_counts[c]))
            for c in range(self.n_classes)
        }

        for epoch in range(self.epochs):
            rng.shuffle(indices)
            step_lr = self.lr / (1.0 + 0.025 * epoch)

            for i in indices:
                x = X[i]
                target = y[i]
                probs = self.predict_proba_one(x)
                cw = class_weight[target]

                for c in range(self.n_classes):
                    err = (probs[c] - (1.0 if c == target else 0.0)) * cw
                    self.bias[c] -= step_lr * err
                    w = self.weights[c]
                    for idx, val in x.items():
                        w[idx] -= step_lr * (err * val + self.l2 * w[idx])

            # Mild L2 weight decay across all weights once per epoch
            decay = 1.0 - step_lr * self.l2 * 2.0
            for c in range(self.n_classes):
                w = self.weights[c]
                for j in range(self.n_features):
                    if w[j] != 0.0:
                        w[j] *= decay

        return self


# =========================================================================
# 4. Training-time Data Augmentation (applied to training folds only)
# =========================================================================
def augment(texts: list[str], labels: list[str], seed: int = 7) -> tuple[list[str], list[str]]:
    rng = random.Random(seed)
    out_t, out_y = list(texts), list(labels)
    for t, lbl in zip(texts, labels):
        words = t.split()
        # Word dropout variant
        if len(words) >= 4:
            drop = rng.randrange(len(words))
            out_t.append(" ".join(w for i, w in enumerate(words) if i != drop))
            out_y.append(lbl)
        # Polite prefix variant
        out_t.append(f"{rng.choice(AUG_PREFIXES)} {t}")
        out_y.append(lbl)
    return out_t, out_y


# =========================================================================
# 5. Evaluation (Stratified K-Fold CV) & Compact Sparse Export
# =========================================================================
def evaluate_kfold(texts: list[str], labels: list[str], k: int = 5, max_features: int = 2000) -> tuple[float, dict[str, float]]:
    classes = sorted(set(labels))
    class_to_idx = {c: i for i, c in enumerate(classes)}

    by_class = defaultdict(list)
    for t, lbl in zip(texts, labels):
        by_class[lbl].append(t)

    rng = random.Random(42)
    folds = [[] for _ in range(k)]
    for lbl, items in by_class.items():
        items_copy = list(items)
        rng.shuffle(items_copy)
        for i, text in enumerate(items_copy):
            folds[i % k].append((text, lbl))

    correct = 0
    total = 0
    per_class_correct = Counter()
    per_class_total = Counter()

    for val_fold in range(k):
        train_texts, train_y = [], []
        val_texts, val_y = [], []
        for f_idx, fold in enumerate(folds):
            for text, lbl in fold:
                if f_idx == val_fold:
                    val_texts.append(text)
                    val_y.append(class_to_idx[lbl])
                else:
                    train_texts.append(text)
                    train_y.append(class_to_idx[lbl])

        aug_texts, aug_labels = augment(train_texts, [classes[i] for i in train_y], seed=val_fold)
        train_texts = aug_texts
        train_y = [class_to_idx[l] for l in aug_labels]

        vec = SparseTfidfVectorizer(min_df=1, max_features=max_features).fit(train_texts)
        X_train = vec.transform(train_texts)
        X_val = vec.transform(val_texts)

        clf = MultinomialLogisticRegression(len(classes), len(vec.vocab), seed=42 + val_fold)
        clf.fit(X_train, train_y)

        for x, true_c in zip(X_val, val_y):
            pred_c = clf.predict_one(x)
            total += 1
            per_class_total[classes[true_c]] += 1
            if pred_c == true_c:
                correct += 1
                per_class_correct[classes[true_c]] += 1

    per_class_acc = {
        c: round(per_class_correct[c] / max(1, per_class_total[c]), 3)
        for c in classes
    }
    return round(correct / max(1, total), 4), per_class_acc


def train_and_export_model(texts: list[str], labels: list[str], max_features: int = 1800, weight_threshold: float = 0.015) -> dict:
    classes = sorted(set(labels))
    class_to_idx = {c: i for i, c in enumerate(classes)}
    orig_X_texts, orig_y = texts, [class_to_idx[lbl] for lbl in labels]

    texts, labels = augment(texts, labels)
    y = [class_to_idx[lbl] for lbl in labels]

    vec = SparseTfidfVectorizer(min_df=1, max_features=max_features).fit(texts)
    X = vec.transform(texts)

    clf = MultinomialLogisticRegression(len(classes), len(vec.vocab), seed=42)
    clf.fit(X, y)

    X_orig = vec.transform(orig_X_texts)
    train_correct = sum(1 for x, true_c in zip(X_orig, orig_y) if clf.predict_one(x) == true_c)
    train_acc = round(train_correct / max(1, len(orig_y)), 4)

    # Prune tiny weights & serialize sparse rows for super compact JSON
    used_feature_indices = set()
    for c in range(len(classes)):
        for j, val in enumerate(clf.weights[c]):
            if abs(val) >= weight_threshold:
                used_feature_indices.add(j)

    idx_to_feat = {idx: feat for feat, idx in vec.vocab.items()}
    compact_indices = sorted(used_feature_indices)
    old_to_new = {old: new for new, old in enumerate(compact_indices)}

    compact_vocab = [idx_to_feat[old] for old in compact_indices]
    compact_idf = [round(vec.idf[old], 3) for old in compact_indices]

    # Store each class weights as flat [featIdx, weight, featIdx, weight, ...] for ultra-compact size
    sparse_weights = []
    for c in range(len(classes)):
        row = []
        for old in compact_indices:
            val = clf.weights[c][old]
            if abs(val) >= weight_threshold:
                row.append(old_to_new[old])
                row.append(round(val, 3))
        sparse_weights.append(row)

    return {
        "classes": classes,
        "vocab": compact_vocab,
        "idf": compact_idf,
        "bias": [round(b, 3) for b in clf.bias],
        "featureBoost": FEATURE_BOOST,
        "sparseWeights": sparse_weights,
        "metrics": {
            "samples": len(texts),
            "features": len(compact_vocab),
            "trainAccuracy": train_acc,
        },
    }


def main():
    with open(DATASET_PATH, "r", encoding="utf-8") as f:
        dataset = json.load(f)

    # Merge extra short/colloquial samples
    if os.path.exists(EXTRA_DATASET_PATH):
        with open(EXTRA_DATASET_PATH, "r", encoding="utf-8") as f:
            extra = json.load(f)
        for k, samples in extra.get("intents", {}).items():
            dataset["intents"].setdefault(k, []).extend(samples)
        for k, samples in extra.get("specialties", {}).items():
            dataset["specialties"][k]["samples"].extend(samples)

    # Every specialty sample is also a symptom description -> enrich symptom_triage intent
    for info in dataset["specialties"].values():
        for s in info["samples"]:
            if not any(kw in s for kw in ("عايز دكتور", "عايزة دكتورة", "دكتور ", "doctor", "specialist", "clinic")):
                dataset["intents"]["symptom_triage"].append(s)
    dataset["intents"]["symptom_triage"] = list(dict.fromkeys(dataset["intents"]["symptom_triage"]))

    # 1. Prepare Intent dataset
    intent_texts, intent_labels = [], []
    for intent_name, samples in dataset["intents"].items():
        for s in samples:
            intent_texts.append(s)
            intent_labels.append(intent_name)

    # 2. Prepare Specialty dataset
    spec_texts, spec_labels = [], []
    specialty_meta = {}
    for spec_key, info in dataset["specialties"].items():
        specialty_meta[spec_key] = {
            "labelAr": info["labelAr"],
            "labelEn": info["labelEn"],
            "clinicMatchTerms": info["clinicMatchTerms"],
        }
        for s in info["samples"]:
            spec_texts.append(s)
            spec_labels.append(spec_key)

    print("=== Dorak AI Model Training ===")
    print(f"Intent samples: {len(intent_texts)} across {len(dataset['intents'])} classes")
    print(f"Specialty samples: {len(spec_texts)} across {len(dataset['specialties'])} classes")

    import sys
    if "--fast" in sys.argv:
        intent_cv_acc, intent_per_class, spec_cv_acc, spec_per_class = 0.0, {}, 0.0, {}
    else:
        intent_cv_acc, intent_per_class = evaluate_kfold(intent_texts, intent_labels, k=5, max_features=2500)
        spec_cv_acc, spec_per_class = evaluate_kfold(spec_texts, spec_labels, k=5, max_features=2000)

    print(f"\n[Intent Model]    5-Fold CV Accuracy: {intent_cv_acc * 100:.1f}%")
    print(f"[Specialty Model] 5-Fold CV Accuracy: {spec_cv_acc * 100:.1f}%")

    intent_model = train_and_export_model(intent_texts, intent_labels, max_features=2500, weight_threshold=0.18)
    intent_model["metrics"]["cvAccuracy"] = intent_cv_acc

    specialty_model = train_and_export_model(spec_texts, spec_labels, max_features=2000, weight_threshold=0.18)
    specialty_model["metrics"]["cvAccuracy"] = spec_cv_acc

    bundle = {
        "name": "Dorak Custom ML Model",
        "version": dataset["metadata"]["version"],
        "architecture": "TF-IDF (Word Unigrams/Bigrams + Char 3-4 Grams) + Multinomial Logistic Regression",
        "intentModel": intent_model,
        "specialtyModel": specialty_model,
        "specialtyMeta": specialty_meta,
    }

    # Export pure JSON for backend engineer
    with open(EXPORT_JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(bundle, f, ensure_ascii=False, separators=(",", ":"))

    # Export JS module for GitHub Pages & file:// zero-CORS loading
    js_content = (
        "// Auto-generated by training/train_model.py — Dorak Custom Trained ML Model\n"
        "// Runs 100% locally in the browser (GitHub Pages & file://) with zero external API limits.\n"
        "window.Dorak = window.Dorak || {};\n"
        f"window.Dorak.ML_MODEL = {json.dumps(bundle, ensure_ascii=False, separators=(',', ':'))};\n"
    )
    with open(EXPORT_JS_PATH, "w", encoding="utf-8") as f:
        f.write(js_content)

    json_kb = os.path.getsize(EXPORT_JSON_PATH) / 1024
    js_kb = os.path.getsize(EXPORT_JS_PATH) / 1024
    print(f"\nExported:")
    print(f"  - {EXPORT_JSON_PATH} ({json_kb:.1f} KB)")
    print(f"  - {EXPORT_JS_PATH} ({js_kb:.1f} KB)")
    print(f"\nIntent Train Acc:    {intent_model['metrics']['trainAccuracy'] * 100:.1f}% | Features: {intent_model['metrics']['features']}")
    print(f"Specialty Train Acc: {specialty_model['metrics']['trainAccuracy'] * 100:.1f}% | Features: {specialty_model['metrics']['features']}")
    print("\nPer-class Intent CV Accuracy:")
    for k_name, acc in intent_per_class.items():
        print(f"  - {k_name:20s}: {acc * 100:.1f}%")
    print("\nPer-class Specialty CV Accuracy:")
    for k_name, acc in spec_per_class.items():
        print(f"  - {k_name:20s}: {acc * 100:.1f}%")


if __name__ == "__main__":
    main()
