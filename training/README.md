# Dorak AI — Custom Trained Model

A model trained specifically for Dorak. It runs **inside the browser** (GitHub Pages / `file://`) with **no external API, no limits, no cost**.

## Architecture
- **Features:** TF-IDF over word unigrams + word bigrams + character 3–4 grams. The character n-grams help with Arabic word forms, Egyptian dialect and typos.
- **Classifier:** Multinomial Logistic Regression (softmax + L2), written in pure Python with no libraries.
- **Two models:**
  1. **Intent model** (13 intents): emergency, symptom triage, booking, tracking a turn, cancelling, ETA, fastest clinic, nearest clinic, prices, working hours, specialty guidance, greetings, thanks.
  2. **Specialty model** (9 specialties): internal medicine & cardiology, pediatrics, dentistry, ophthalmology, dermatology, orthopedics, OB/GYN, ENT, neurology.
- **Clinic matching is dynamic:** any new clinic that registers and gets approved is suggested automatically based on its specialty, with no retraining.
- **Safety layer:** a fixed emergency check runs before the model, so emergencies are always caught.

## Files
| File | Role |
|---|---|
| `training/dataset.json` | Main dataset (Egyptian Arabic, MSA, English) |
| `training/dataset_extra.json` | Extra short, colloquial sentences |
| `training/train_model.py` | Training + 5-fold cross-validation + export |
| `training/dorak-model.json` | The trained model as plain JSON (for the backend engineer) |
| `js/dorak-model.js` | The same model as JS for the browser |
| `js/ml-engine.js` | Browser inference engine + chatbot hookup |
| `training/test_model.js` | Test on sentences not in the training data |
| `training/test_e2e.js` | Full test with the real Store (booking / cancelling / new clinics) |

## Retraining (after adding data)
```bash
python training/train_model.py          # full training + accuracy measurement
python training/train_model.py --fast   # fast training without cross-validation
node training/test_model.js
node training/test_e2e.js
```
To improve the model: add sentences to `dataset_extra.json` under the right intent or specialty, then retrain.

## Notes for the backend engineer
`training/dorak-model.json` is self-contained, so the same model can be served from an API in any language:
1. Normalize the text (`normalizeText`): strip diacritics, unify alef forms, ة→ه, ى→ي.
2. Extract features (`w:` / `b:` / `c:`) the same way as `extractFeatures` in `ml-engine.js`.
3. TF = `1 + ln(count)` × `idf` × `featureBoost`, then L2 normalization.
4. `logit[c] = bias[c] + Σ weight × x` (weights are stored sparse as `[featIdx, w, featIdx, w, ...]`), then softmax.
