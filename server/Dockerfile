FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
# Bộ nhận mặt chỉ cần bản chạy bằng CPU: bỏ các bản khác của onnxruntime-web để ảnh Docker nhẹ bớt khoảng 130 MB.
RUN npm ci --omit=dev && npm cache clean --force \
  && find node_modules/onnxruntime-web/dist -type f ! -name 'ort.node.min.mjs' ! -name 'ort-wasm-simd-threaded.wasm' ! -name 'ort-wasm-simd-threaded.mjs' -delete
COPY *.mjs *.onnx *.jpg app-android.* ./
ENV DATA_DIR=/data PORT=8787
EXPOSE 8787
CMD ["node", "index.mjs"]
