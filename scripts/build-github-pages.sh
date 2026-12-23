#!/usr/bin/env bash
set -euo pipefail

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
output_dir="${project_root}/.pages-dist"

node "${project_root}/scripts/release-artifact.mjs" clean

"${project_root}/node_modules/.bin/esbuild" \
  "${project_root}/github-entry.tsx" \
  --bundle \
  --minify \
  --platform=browser \
  --format=iife \
  --jsx=automatic \
  --outfile="${output_dir}/app.js"

cp "${project_root}/app/globals.css" "${output_dir}/styles.css"
mkdir -p "${output_dir}/ocr"
cp "${project_root}/node_modules/pdfjs-dist/build/pdf.worker.min.mjs" "${output_dir}/ocr/"
cp "${project_root}/node_modules/tesseract.js/dist/worker.min.js" "${output_dir}/ocr/"
cp "${project_root}/node_modules/tesseract.js-core/tesseract-core-lstm.js" "${output_dir}/ocr/"
cp "${project_root}/node_modules/tesseract.js-core/tesseract-core-lstm.wasm" "${output_dir}/ocr/"
cp "${project_root}/node_modules/@tesseract.js-data/deu/4.0.0_best_int/deu.traineddata.gz" "${output_dir}/ocr/"
cp "${project_root}/node_modules/pdfjs-dist/LICENSE" "${output_dir}/ocr/pdfjs-LICENSE.txt"
cp "${project_root}/node_modules/tesseract.js-core/LICENSE" "${output_dir}/ocr/tesseract-LICENSE.txt"
cp "${project_root}/node_modules/tesseract.js/LICENSE.md" "${output_dir}/ocr/tesseract-worker-LICENSE.txt"
cp "${project_root}/scripts/ocr-assets-notice.txt" "${output_dir}/ocr/NOTICE.txt"

build_hash="$(node "${project_root}/scripts/release-artifact.mjs" build-hash)"
sed "s/__BUILD_HASH__/${build_hash}/g" \
  "${project_root}/github-pages/index.html" \
  > "${output_dir}/index.html"
cp "${output_dir}/index.html" "${output_dir}/404.html"
cp "${project_root}/public/favicon.svg" "${output_dir}/favicon.svg"
cp "${project_root}/public/og.png" "${output_dir}/og.png"
mkdir -p "${output_dir}/branding"
cp -R "${project_root}/public/branding/." "${output_dir}/branding/"
: > "${output_dir}/.nojekyll"
node "${project_root}/scripts/release-artifact.mjs" provenance

node --check "${output_dir}/app.js"

for required_file in index.html 404.html app.js styles.css favicon.svg og.png .nojekyll; do
  test -f "${output_dir}/${required_file}"
done

for referenced_file in app.js styles.css favicon.svg og.png; do
  test -f "${output_dir}/${referenced_file}"
done

for branding_file in volksbank-pur-logo.png private-banking-logo.png private-banking-logo-cropped.png; do
  test -f "${output_dir}/branding/${branding_file}"
done

node "${project_root}/scripts/release-artifact.mjs" seal
echo "GitHub-Pages-Build vollständig: ${output_dir}"
