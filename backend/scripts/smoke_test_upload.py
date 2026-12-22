"""Verify image upload -> GCS -> serve back on a deployed environment."""
import io
import json
import os
import urllib.request

from PIL import Image

BASE = os.getenv("SMOKE_BASE", "http://127.0.0.1:8020")
EMAIL = os.getenv("SMOKE_SCHOOL_EMAIL", "")
PASSWORD = os.getenv("SMOKE_SCHOOL_PASSWORD", "")
if not (EMAIL and PASSWORD):
    raise SystemExit("SMOKE_SCHOOL_EMAIL and SMOKE_SCHOOL_PASSWORD must be set in the environment.")

login = urllib.request.Request(
    BASE + "/api/v1/auth/login",
    data=json.dumps({"email": EMAIL, "password": PASSWORD}).encode(),
    method="POST",
    headers={"Content-Type": "application/json"},
)
token = json.loads(urllib.request.urlopen(login, timeout=60).read())["access_token"]
print("login ok")

buf = io.BytesIO()
Image.new("RGB", (32, 32), (30, 58, 138)).save(buf, format="PNG")
png = buf.getvalue()
boundary = "----edvaultboundary"
body = (
    f"--{boundary}\r\n"
    'Content-Disposition: form-data; name="file"; filename="x.png"\r\n'
    "Content-Type: image/png\r\n\r\n"
).encode() + png + f"\r\n--{boundary}--\r\n".encode()

req = urllib.request.Request(BASE + "/api/v1/media/school-logo", data=body, method="POST")
req.add_header("Content-Type", "multipart/form-data; boundary=" + boundary)
req.add_header("Authorization", "Bearer " + token)
result = json.loads(urllib.request.urlopen(req, timeout=90).read())
url = result["url"]
print("uploaded:", url)

# GCS_PUBLIC_BASE makes this URL absolute in production
# (https://storage.googleapis.com/<bucket>/...), so only prefix relative paths.
fetched = urllib.request.urlopen(
    url if url.startswith("http") else BASE + url, timeout=60
).read()
print("served bytes:", len(fetched), "non-empty:", len(fetched) > 0)
assert (url.startswith("/uploads/") or url.startswith("http")) and len(fetched) > 0
print("UPLOAD TEST PASSED")
