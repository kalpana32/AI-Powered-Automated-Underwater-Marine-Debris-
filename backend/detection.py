
import cv2
import numpy as np


def detect_objects(image_path):

    image = cv2.imread(image_path)

    if image is None:
        return {"error": "Unable to read image"}

    # Convert image to grayscale
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)

    # Improve image contrast
    clahe = cv2.createCLAHE(
        clipLimit=2.0,
        tileGridSize=(8, 8)
    )

    enhanced = clahe.apply(gray)

    # Remove small image noise
    blurred = cv2.GaussianBlur(
        enhanced,
        (5, 5),
        0
    )

    # Threshold processing
    _, threshold = cv2.threshold(
        blurred,
        150,
        255,
        cv2.THRESH_BINARY
    )

    # Remove small noise regions
    kernel = np.ones((5, 5), np.uint8)

    cleaned = cv2.morphologyEx(
        threshold,
        cv2.MORPH_OPEN,
        kernel
    )

    # Join nearby regions
    cleaned = cv2.morphologyEx(
        cleaned,
        cv2.MORPH_CLOSE,
        np.ones((9, 9), np.uint8)
    )

    # Find object regions
    contours, _ = cv2.findContours(
        cleaned,
        cv2.RETR_EXTERNAL,
        cv2.CHAIN_APPROX_SIMPLE
    )

    detections = []

    image_area = image.shape[0] * image.shape[1]

    # Minimum area based on image size
    min_area = max(500, image_area * 0.0003)

    for contour in contours:

        area = cv2.contourArea(contour)

        if area >= min_area:

            x, y, w, h = cv2.boundingRect(contour)

            if w >= 15 and h >= 15:

                detections.append({
                    "x": int(x),
                    "y": int(y),
                    "width": int(w),
                    "height": int(h),
                    "area": int(area),
                    "category": "Potential object",
                    "type": "Unclassified"
                })

    # Show larger regions first
    detections.sort(
        key=lambda item: item["area"],
        reverse=True
    )

    # Limit displayed regions
    detections = detections[:30]

    return {
        "total_objects": len(detections),
        "detections": detections
    }
