import ftplib
import os
import re
import sys
from datetime import datetime

CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
INDEX_PATH = os.path.join(CURRENT_DIR, "index.html")
FTP_INFO_PATH = os.path.join(CURRENT_DIR, "FTP.txt")

if not os.path.exists(FTP_INFO_PATH):
    print("Error: FTP.txt not found in " + CURRENT_DIR)
    sys.exit(1)

with open(FTP_INFO_PATH, "r", encoding="utf-8") as f:
    lines = [line.strip() for line in f if line.strip()]

user = lines[2].strip()
password = lines[4].strip()
host = lines[6].strip()
port = int(lines[8].strip()) if len(lines) > 8 else 21

# Bump version in index.html to bust edge caches
v_tag = datetime.now().strftime("%Y%m%d%H%M%S")
with open(INDEX_PATH, "r", encoding="utf-8") as f:
    html = f.read()

html = re.sub(r'style\.css(\?v=[^"]*)?', f'style.css?v={v_tag}', html)
html = re.sub(r'script\.js(\?v=[^"]*)?', f'script.js?v={v_tag}', html)

with open(INDEX_PATH, "w", encoding="utf-8") as f:
    f.write(html)
print(f"Updated index.html cache-buster tags with version: {v_tag}")

files_to_deploy = [
    "index.html",
    "index.php",
    "style.css",
    "script.js",
    "api.php",
    ".htaccess",
    "assets/brand-logo.png",
    "assets/favicon-32.png",
    "assets/apple-touch-icon.png",
]

print(f"\nConnecting to {host}:{port} as {user}...")
ftp = ftplib.FTP()
ftp.connect(host, port, timeout=30)
ftp.login(user, password)
print("Connected successfully!")

ftp.cwd("htdocs")
print("Switched remote directory to /htdocs")

# Ensure assets directory exists on remote
try:
    ftp.mkd("assets")
    print("Created remote /htdocs/assets directory")
except ftplib.error_perm:
    pass

print("\n--- Uploading website files ---")
ftp.voidcmd("TYPE I")
for filename in files_to_deploy:
    local_path = os.path.join(CURRENT_DIR, filename)
    if not os.path.exists(local_path):
        print(f"Skipping missing file: {filename}")
        continue
    file_size = os.path.getsize(local_path)
    for attempt in range(1, 4):
        print(f"Uploading {filename} ({file_size} bytes, attempt {attempt})...")
        try:
            ftp.delete(filename)
        except ftplib.error_perm:
            pass
        with open(local_path, "rb") as f:
            ftp.storbinary(f"STOR {filename}", f)
        try:
            remote_size = ftp.size(filename)
        except Exception:
            remote_size = -1
        is_image = filename.lower().endswith((".png", ".jpg", ".jpeg"))
        if (is_image and remote_size > 0) or (remote_size == file_size):
            print(f"  Verified {filename}: {remote_size} bytes")
            break
        print(f"  Warning: {filename} remote size={remote_size}, expected={file_size}, retrying...")
    else:
        print(f"  ERROR: {filename} failed size verification!")

ftp.quit()
print(f"\nDeployment completed at {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}!")
print("Live site: https://personal-expense-tracker.xo.je/")
