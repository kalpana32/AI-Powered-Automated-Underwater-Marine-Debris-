
from flask import Flask, request, jsonify
from flask_cors import CORS
from werkzeug.utils import secure_filename
from detection import detect_objects
import os
import uuid

app = Flask(__name__)
CORS(app)

UPLOAD_FOLDER = "uploads"
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

app.config["UPLOAD_FOLDER"] = UPLOAD_FOLDER
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024

ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png"}


@app.route("/")
def home():
    return jsonify({
        "message": "Underwater Marine Debris Detection API is running!"
    })


@app.route("/api/detect", methods=["POST"])
def detect():

    if "image" not in request.files:
        return jsonify({"error": "No image uploaded"}), 400

    image = request.files["image"]

    if image.filename == "":
        return jsonify({"error": "No file selected"}), 400

    original_name = secure_filename(image.filename)
    extension = os.path.splitext(original_name)[1].lower()

    if extension not in ALLOWED_EXTENSIONS:
        return jsonify({
            "error": "Only JPG and PNG images allowed"
        }), 400

    filename = f"{uuid.uuid4().hex}{extension}"
    filepath = os.path.join(
        app.config["UPLOAD_FOLDER"], filename
    )

    try:
        image.save(filepath)

        result = detect_objects(filepath)

        if "error" in result:
            return jsonify(result), 400

        return jsonify({
            "success": True,
            "message": "Image processed successfully",
            "filename": filename,
            "total_objects": result["total_objects"],
            "detections": result["detections"]
        })

    except Exception as error:
        return jsonify({
            "success": False,
            "error": str(error)
        }), 500


@app.errorhandler(413)
def file_too_large(error):
    return jsonify({
        "error": "File size must be below 10 MB"
    }), 413


if __name__ == "__main__":
    app.run(debug=True, port=5000)
