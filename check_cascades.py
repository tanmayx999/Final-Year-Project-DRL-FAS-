import cv2
import os

# FIX: haarcascade_profileface.xml does NOT exist in standard OpenCV.
# Use these correct cascade files instead:
cascades_to_check = {
    "frontalface_default": cv2.data.haarcascades + 'haarcascade_frontalface_default.xml',
    "frontalface_alt2":    cv2.data.haarcascades + 'haarcascade_frontalface_alt2.xml',
    "eye":                 cv2.data.haarcascades + 'haarcascade_eye.xml',
    "smile":               cv2.data.haarcascades + 'haarcascade_smile.xml',
}

print(f"OpenCV version: {cv2.__version__}")
print(f"Haarcascades path: {cv2.data.haarcascades}")
print()

all_ok = True
for name, path in cascades_to_check.items():
    exists = os.path.exists(path)
    clf = cv2.CascadeClassifier(path) if exists else None
    loaded = clf is not None and not clf.empty()
    status = "OK" if loaded else ("FILE MISSING" if not exists else "FAILED TO LOAD")
    print(f"  {name:30s} {status}")
    if not loaded:
        all_ok = False

print()
if all_ok:
    print("All required cascades loaded successfully.")
else:
    print("Some cascades failed. Check your OpenCV installation:")
    print("   pip install --upgrade opencv-python")
