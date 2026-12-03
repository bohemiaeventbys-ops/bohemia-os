#!/usr/bin/env bash
# Usage : pack-figurines.sh <dossier source: kind/nom/*.jpg, ou stock/manifest.tsv + stock/*.jpg> <repo> <nom-envoi> <clé publique .pem (log du workflow)>
set -euo pipefail
SRC=$1; REPO=$2; NAME=$3; PUB=$4
W=$(mktemp -d); mkdir "$W/t"
python3 -I - "$SRC" "$W/t" <<'PY'
import sys, os, shutil
from PIL import Image, ImageOps
src, dst = sys.argv[1], sys.argv[2]
n = 0
for root, _, files in os.walk(src):
    for f in sorted(files):
        rel = os.path.relpath(root, src)
        if f.endswith('.tsv'):  # manifeste du stock (stock/manifest.tsv)
            os.makedirs(os.path.join(dst, rel), exist_ok=True); shutil.copy(os.path.join(root, f), os.path.join(dst, rel, f)); continue
        if not f.lower().endswith(('.jpg', '.jpeg', '.png', '.heic', '.webp')): continue
        os.makedirs(os.path.join(dst, rel), exist_ok=True)
        im = ImageOps.exif_transpose(Image.open(os.path.join(root, f))).convert('RGB')
        im.thumbnail((1800, 1800))
        im.save(os.path.join(dst, rel, os.path.splitext(f)[0] + '.jpg'), 'JPEG', quality=85, optimize=True)
        n += 1
print('photos', n)
PY
tar -cf "$W/p.tar" -C "$W/t" .
openssl rand -hex 32 > "$W/k"
openssl enc -aes-256-cbc -pbkdf2 -iter 100000 -salt -pass "file:$W/k" -in "$W/p.tar" -out "$REPO/import-figurines/$NAME.tar.enc"
openssl pkeyutl -encrypt -pubin -inkey "$PUB" -pkeyopt rsa_padding_mode:oaep -pkeyopt rsa_oaep_md:sha256 -in "$W/k" -out "$REPO/import-figurines/$NAME.key.enc"
rm -rf "$W"; ls -la "$REPO/import-figurines/$NAME".*
