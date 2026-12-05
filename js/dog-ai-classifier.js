// =========================================================
// AI 狗狗品種圖像辨識引擎 (js/dog-ai-classifier.js)
// 支援：上傳照片 / 即時鏡頭雙模式、取消重置恢復原樣、按需載入 TF.js、
//       優先讀取本地 ./my_model/ 並自動備援 Teachable Machine 雲端連結、
//       辨識結果自動串聯 breeds.html 品種百科精準跳轉
// =========================================================
document.addEventListener('DOMContentLoaded', () => {
    const card = document.getElementById('aiBreedCard');
    if (!card) return;

    // 優先使用專案本地 ./my_model/（上傳 機器學習狗狗.zip 內的 3 個檔案即可）
    // 若尚未上傳本地資料夾，自動備援至同學的 Teachable Machine 雲端共用模型
    const LOCAL_MODEL_URL = './my_model/';
    const CLOUD_MODEL_URL = 'https://teachablemachine.withgoogle.com/models/84YNbcif1/';

    const TFJS_CDN = 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@latest/dist/tf.min.js';
    const TM_IMAGE_CDN = 'https://cdn.jsdelivr.net/npm/@teachablemachine/image@latest/dist/teachablemachine-image.min.js';

    // 模型 16 種犬種標籤 ➔ 對應 breeds.html 卡片精準定位名稱（null 代表百科尚未收錄）
    const BREED_FOCUS_MAP = {
        '黃金獵犬': '黃金獵犬',
        '拉布拉多犬': '拉布拉多',
        '哈士奇': '哈士奇',
        '德國牧羊犬': '德國牧羊犬',
        '台灣犬': '台灣土狗',
        '柴犬': '柴犬',
        '法國鬥牛犬': '法國鬥牛犬',
        '柯基': '柯基犬',
        '邊境牧羊犬': '邊境牧羊犬',
        '博美犬': '博美',
        '吉娃娃': '吉娃娃',
        '貴賓犬': '貴賓犬',
        '比熊犬': '比熊犬',
        '阿拉斯加雪橇犬': null,
        '馬爾濟斯': null,
        '臘腸狗': null
    };

    // DOM 元素
    const modeUploadBtn = document.getElementById('aiModeUploadBtn');
    const modeWebcamBtn = document.getElementById('aiModeWebcamBtn');
    const uploadPane = document.getElementById('aiUploadPane');
    const webcamPane = document.getElementById('aiWebcamPane');

    const fileInput = document.getElementById('aiFileInput');
    const dropZone = document.getElementById('aiDropZone');
    const previewBox = document.getElementById('aiImagePreviewBox');
    const previewImg = document.getElementById('aiPreviewImg');
    const changePhotoBtn = document.getElementById('aiChangePhotoBtn');
    const resetPhotoBtn = document.getElementById('aiResetPhotoBtn');
    const clearResultsBtn = document.getElementById('aiClearResultsBtn');

    const webcamContainer = document.getElementById('aiWebcamContainer');
    const webcamPlaceholder = document.getElementById('aiWebcamPlaceholder');
    const startWebcamBtn = document.getElementById('aiStartWebcamBtn');
    const stopWebcamBtn = document.getElementById('aiStopWebcamBtn');

    const statusMsg = document.getElementById('aiStatusMsg');
    const resultsBox = document.getElementById('aiResultsBox');
    const predictionsList = document.getElementById('aiPredictionsList');
    const breedLinkWrap = document.getElementById('aiBreedLinkWrap');

    // 狀態
    let model = null;
    let modelPromise = null;
    let webcam = null;
    let rafId = null;
    let isWebcamRunning = false;
    let lastPredictTs = 0;

    function showStatus(text, isError = false) {
        if (!statusMsg) return;
        statusMsg.style.display = 'block';
        statusMsg.classList.toggle('is-error', isError);
        statusMsg.innerHTML = isError
            ? `<i class="fas fa-exclamation-circle"></i> ${text}`
            : `<i class="fas fa-spinner fa-spin"></i> ${text}`;
    }

    function hideStatus() {
        if (statusMsg) statusMsg.style.display = 'none';
    }

    function loadScriptOnce(src) {
        return new Promise((resolve, reject) => {
            const existing = document.querySelector(`script[src="${src}"]`);
            if (existing) {
                if (existing.dataset.loaded === 'true') return resolve();
                existing.addEventListener('load', () => resolve(), { once: true });
                existing.addEventListener('error', () => reject(new Error('載入腳本失敗：' + src)), { once: true });
                return;
            }
            const s = document.createElement('script');
            s.src = src;
            s.async = true;
            s.onload = () => {
                s.dataset.loaded = 'true';
                resolve();
            };
            s.onerror = () => reject(new Error('載入腳本失敗：' + src));
            document.head.appendChild(s);
        });
    }

    async function ensureModelLoaded() {
        if (model) return model;
        if (modelPromise) return modelPromise;

        modelPromise = (async () => {
            showStatus('首次啟動：載入 AI 模型中，請稍候...');
            if (typeof window.tf === 'undefined') {
                await loadScriptOnce(TFJS_CDN);
            }
            if (typeof window.tmImage === 'undefined') {
                await loadScriptOnce(TM_IMAGE_CDN);
            }

            // 優先讀取專案內的 ./my_model/，失敗時自動切換至雲端連結
            try {
                model = await window.tmImage.load(
                    LOCAL_MODEL_URL + 'model.json',
                    LOCAL_MODEL_URL + 'metadata.json'
                );
            } catch (localErr) {
                model = await window.tmImage.load(
                    CLOUD_MODEL_URL + 'model.json',
                    CLOUD_MODEL_URL + 'metadata.json'
                );
            }
            hideStatus();
            return model;
        })().catch((err) => {
            modelPromise = null;
            showStatus('AI 模型載入失敗，請檢查網路連線後重試。', true);
            throw err;
        });

        return modelPromise;
    }

    function escapeHtml(str) {
        if (!str) return '';
        const amp = String.fromCharCode(38);
        return String(str)
            .replace(/&/g, amp + 'amp;')
            .replace(/</g, amp + 'lt;')
            .replace(/>/g, amp + 'gt;')
            .replace(/"/g, amp + 'quot;')
            .replace(/'/g, amp + '#39;');
    }

    function renderPredictions(predictions) {
        if (!predictions || predictions.length === 0) return;
        const sorted = [...predictions]
            .sort((a, b) => b.probability - a.probability)
            .slice(0, 3);

        resultsBox.style.display = 'block';
        predictionsList.innerHTML = sorted.map((item, idx) => {
            const pct = (item.probability * 100).toFixed(1);
            const rowClass = idx === 0 ? 'is-top' : (idx === 1 ? 'is-second' : '');
            return `
                <div class="ai-pred-row ${rowClass}">
                    <div class="ai-pred-top">
                        <span class="ai-pred-name">${idx + 1}. ${escapeHtml(item.className)}</span>
                        <span class="ai-pred-pct">${pct}%</span>
                    </div>
                    <div class="ai-pred-bar-bg">
                        <div class="ai-pred-bar-fill" style="width: ${Math.max(2, Math.min(100, item.probability * 100))}%;"></div>
                    </div>
                </div>`;
        }).join('');

        // 串聯品種百科
        const top = sorted[0];
        if (top && top.probability >= 0.25) {
            const focusTarget = BREED_FOCUS_MAP[top.className];
            if (focusTarget) {
                breedLinkWrap.innerHTML = `
                    <a href="breeds.html?focus=${encodeURIComponent(focusTarget)}" class="ai-breed-link-btn">
                        <i class="fas fa-book-open"></i> 查看「${escapeHtml(top.className)}」品種百科 <i class="fas fa-arrow-right"></i>
                    </a>`;
            } else {
                breedLinkWrap.innerHTML = `
                    <a href="forum.html?q=${encodeURIComponent(top.className)}" class="ai-breed-link-btn is-secondary">
                        <i class="fas fa-comments"></i> 百科籌備中，去討論區聊聊「${escapeHtml(top.className)}」 <i class="fas fa-arrow-right"></i>
                    </a>`;
            }
        } else {
            breedLinkWrap.innerHTML = '';
        }
    }

    // =========================================================
    // 1. 雙模式切換
    // =========================================================
    function switchMode(mode) {
        if (mode === 'upload') {
            stopWebcam();
            modeUploadBtn.classList.add('active');
            modeWebcamBtn.classList.remove('active');
            uploadPane.style.display = 'block';
            webcamPane.style.display = 'none';
        } else {
            modeWebcamBtn.classList.add('active');
            modeUploadBtn.classList.remove('active');
            uploadPane.style.display = 'none';
            webcamPane.style.display = 'block';
        }
    }

    if (modeUploadBtn) modeUploadBtn.addEventListener('click', () => switchMode('upload'));
    if (modeWebcamBtn) modeWebcamBtn.addEventListener('click', () => switchMode('webcam'));

    // =========================================================
    // 2. 上傳照片辨識與取消重置流程
    // =========================================================
    async function handleImageFile(file) {
        if (!file || !file.type.startsWith('image/')) {
            showStatus('請選擇有效的圖片檔案（JPG / PNG / WebP）。', true);
            return;
        }

        const reader = new FileReader();
        reader.onload = async (e) => {
            previewImg.src = e.target.result;
            dropZone.style.display = 'none';
            previewBox.style.display = 'flex';

            try {
                const loadedModel = await ensureModelLoaded();
                showStatus('正在辨識狗狗品種...');
                await new Promise((resolve) => {
                    if (previewImg.complete && previewImg.naturalWidth > 0) return resolve();
                    previewImg.onload = () => resolve();
                });
                const prediction = await loadedModel.predict(previewImg);
                hideStatus();
                renderPredictions(prediction);
            } catch (err) {
                console.error('AI 照片辨識失敗:', err);
                showStatus('辨識過程發生錯誤，請換一張清晰照片再試一次。', true);
            }
        };
        reader.readAsDataURL(file);
    }

    if (dropZone && fileInput) {
        dropZone.addEventListener('click', () => fileInput.click());
        dropZone.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInput.click();
            }
        });
        dropZone.addEventListener('dragover', (e) => {
            e.preventDefault();
            dropZone.classList.add('drag-over');
        });
        dropZone.addEventListener('dragleave', () => {
            dropZone.classList.remove('drag-over');
        });
        dropZone.addEventListener('drop', (e) => {
            e.preventDefault();
            dropZone.classList.remove('drag-over');
            if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                handleImageFile(e.dataTransfer.files[0]);
            }
        });
        fileInput.addEventListener('change', () => {
            if (fileInput.files && fileInput.files[0]) {
                handleImageFile(fileInput.files[0]);
                fileInput.value = '';
            }
        });
    }

    function resetClassifier() {
        stopWebcam();
        if (fileInput) fileInput.value = '';
        if (previewImg) previewImg.src = '';
        if (previewBox) previewBox.style.display = 'none';
        if (dropZone) dropZone.style.display = 'flex';
        if (resultsBox) resultsBox.style.display = 'none';
        if (predictionsList) predictionsList.innerHTML = '';
        if (breedLinkWrap) breedLinkWrap.innerHTML = '';
        hideStatus();
    }

    if (changePhotoBtn) {
        changePhotoBtn.addEventListener('click', () => fileInput.click());
    }
    if (resetPhotoBtn) {
        resetPhotoBtn.addEventListener('click', resetClassifier);
    }
    if (clearResultsBtn) {
        clearResultsBtn.addEventListener('click', resetClassifier);
    }

    // =========================================================
    // 3. 即時鏡頭辨識流程 (可隨時開啟/關閉並釋放相機)
    // =========================================================
    async function startWebcam() {
        if (isWebcamRunning) return;
        startWebcamBtn.disabled = true;

        try {
            await ensureModelLoaded();
            showStatus('正在請求鏡頭權限...');

            const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
            const flip = !isMobile;
            webcam = new window.tmImage.Webcam(224, 224, flip);

            // 手機優先嘗試後置鏡頭，失敗則退回預設鏡頭
            if (isMobile) {
                try {
                    await webcam.setup({ facingMode: 'environment' });
                } catch {
                    await webcam.setup();
                }
            } else {
                await webcam.setup();
            }

            await webcam.play();
            isWebcamRunning = true;

            if (webcamPlaceholder) webcamPlaceholder.style.display = 'none';
            webcamContainer.querySelectorAll('canvas').forEach(c => c.remove());
            webcamContainer.appendChild(webcam.canvas);

            startWebcamBtn.style.display = 'none';
            stopWebcamBtn.style.display = 'inline-flex';
            hideStatus();

            lastPredictTs = 0;
            rafId = window.requestAnimationFrame(webcamLoop);
        } catch (err) {
            console.error('鏡頭啟動失敗:', err);
            showStatus('無法開啟鏡頭（請確認瀏覽器已允許相機權限，或改用「上傳照片」辨識）。', true);
            stopWebcam();
        } finally {
            startWebcamBtn.disabled = false;
        }
    }

    async function webcamLoop(timestamp) {
        if (!isWebcamRunning || !webcam) return;
        webcam.update();

        // 每 220ms 更新一次辨識結果，避免文字高速閃爍影響閱讀
        if (!lastPredictTs || timestamp - lastPredictTs >= 220) {
            lastPredictTs = timestamp;
            try {
                const prediction = await model.predict(webcam.canvas);
                renderPredictions(prediction);
            } catch (e) {
                console.error(e);
            }
        }
        rafId = window.requestAnimationFrame(webcamLoop);
    }

    function stopWebcam() {
        isWebcamRunning = false;
        if (rafId) {
            window.cancelAnimationFrame(rafId);
            rafId = null;
        }
        if (webcam) {
            try { webcam.stop(); } catch (e) {}
            webcam = null;
        }
        if (webcamContainer) {
            webcamContainer.querySelectorAll('canvas').forEach(c => c.remove());
        }
        if (webcamPlaceholder) webcamPlaceholder.style.display = 'flex';
        if (startWebcamBtn) startWebcamBtn.style.display = 'inline-flex';
        if (stopWebcamBtn) stopWebcamBtn.style.display = 'none';
    }

    if (startWebcamBtn) startWebcamBtn.addEventListener('click', startWebcam);
    if (stopWebcamBtn) stopWebcamBtn.addEventListener('click', stopWebcam);

    // 離開頁面時自動關閉鏡頭，保護隱私與電量
    window.addEventListener('beforeunload', stopWebcam);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden && isWebcamRunning) stopWebcam();
    });
});
