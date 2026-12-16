// =========================================================
// AI 狗狗品種圖像辨識引擎 (js/dog-ai-classifier.js)
// 支援：上傳照片 / 即時鏡頭雙模式、COCO-SSD 前端「是否含犬隻」防呆守門員、
//       取消重置恢復原樣、按需載入 TF.js、信心度門檻與差距判定、支援犬種清單、
//       優先讀取本地 ./my_model/ 並自動備援 Teachable Machine 雲端連結
// =========================================================
document.addEventListener('DOMContentLoaded', () => {
    const card = document.getElementById('aiBreedCard');
    if (!card) return;

    const LOCAL_MODEL_URL = './my_model/';
    const CLOUD_MODEL_URL = 'https://teachablemachine.withgoogle.com/models/84YNbcif1/';

    const TFJS_CDN = 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@latest/dist/tf.min.js';
    const TM_IMAGE_CDN = 'https://cdn.jsdelivr.net/npm/@teachablemachine/image@latest/dist/teachablemachine-image.min.js';
    const COCO_SSD_CDN = 'https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js';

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

    // COCO-SSD 常見非犬隻物件中文化提示
    const COCO_LABEL_ZH = {
        person: '人物',
        cat: '貓咪',
        bird: '鳥類',
        horse: '馬',
        sheep: '綿羊',
        cow: '牛',
        bear: '熊',
        'teddy bear': '絨毛玩偶',
        car: '汽車',
        motorcycle: '機車',
        bicycle: '腳踏車',
        chair: '椅子',
        couch: '沙發',
        bed: '床鋪',
        'dining table': '桌子',
        'potted plant': '盆栽',
        bottle: '瓶子',
        cup: '杯子',
        bowl: '碗',
        'cell phone': '手機',
        laptop: '筆電',
        tv: '螢幕',
        keyboard: '鍵盤',
        mouse: '滑鼠',
        book: '書籍',
        backpack: '背包',
        handbag: '手提包'
    };

    // 信心度與模糊度門檻（解決 Softmax 對 16 種以外犬種強制硬選的問題）
    const DOG_DETECT_MIN_SCORE = 0.25; // COCO-SSD 偵測到「dog」的最低門檻
    const CONFIDENCE_HIGH = 0.65;      // 低於 65% 視為不確定
    const CONFIDENCE_LOW = 0.45;       // 低於 45% 視為高度可能非內建品種或非清晰犬隻
    const MARGIN_THRESHOLD = 0.20;     // 第 1 與第 2 名差距小於 20% 視為特徵重疊/疑似犬種
    const SUPPORTED_BREEDS = Object.keys(BREED_FOCUS_MAP);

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
    let dogDetector = null;
    let dogDetectorPromise = null;
    let webcam = null;
    let rafId = null;
    let isWebcamRunning = false;
    let isWebcamPredicting = false;
    let forceWebcamPredict = false;
    let lastWebcamNoticeKey = '';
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
            showStatus('首次啟動：載入 AI 品種辨識模型中...');
            if (typeof window.tf === 'undefined') {
                await loadScriptOnce(TFJS_CDN);
            }
            if (typeof window.tmImage === 'undefined') {
                await loadScriptOnce(TM_IMAGE_CDN);
            }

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
            return model;
        })().catch((err) => {
            modelPromise = null;
            showStatus('AI 模型載入失敗，請檢查網路連線後重試。', true);
            throw err;
        });

        return modelPromise;
    }

    // 輕量前端防呆守門員：先確認畫面中是否真的出現「狗」，載入失敗時自動降級不阻斷主流程
    async function ensureDogDetectorLoaded() {
        if (dogDetector) return dogDetector;
        if (dogDetectorPromise) return dogDetectorPromise;

        dogDetectorPromise = (async () => {
            try {
                if (typeof window.tf === 'undefined') {
                    await loadScriptOnce(TFJS_CDN);
                }
                if (typeof window.cocoSsd === 'undefined') {
                    await loadScriptOnce(COCO_SSD_CDN);
                }
                if (window.cocoSsd && typeof window.cocoSsd.load === 'function') {
                    dogDetector = await window.cocoSsd.load({ base: 'lite_mobilenet_v2' });
                }
                return dogDetector;
            } catch (err) {
                console.warn('COCO-SSD 犬隻守門員載入失敗，將降級略過前置檢查:', err);
                dogDetectorPromise = null;
                return null;
            }
        })();

        return dogDetectorPromise;
    }

    async function detectDogInSource(mediaEl) {
        const detector = await ensureDogDetectorLoaded();
        if (!detector) return { hasDog: true, skipped: true, detectedLabels: [] };
        try {
            const detections = await detector.detect(mediaEl, 10, DOG_DETECT_MIN_SCORE);
            const hasDog = detections.some(d => d.class === 'dog' && d.score >= DOG_DETECT_MIN_SCORE);
            const detectedLabels = [];
            detections.forEach(d => {
                if (d.class === 'dog') return;
                const zh = COCO_LABEL_ZH[d.class] || d.class;
                if (!detectedLabels.includes(zh)) detectedLabels.push(zh);
            });
            return { hasDog, skipped: false, detectedLabels: detectedLabels.slice(0, 3) };
        } catch (err) {
            console.warn('犬隻偵測過程發生例外，略過前置檢查:', err);
            return { hasDog: true, skipped: true, detectedLabels: [] };
        }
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

    function buildSupportedBreedsHtml() {
        return `
            <details class="ai-supported-details">
                <summary><i class="fas fa-list-ul"></i> 查看模型支援的 16 種犬種</summary>
                <div class="ai-supported-chips">
                    ${SUPPORTED_BREEDS.map(b => `<span>${escapeHtml(b)}</span>`).join('')}
                </div>
            </details>`;
    }

    function renderNoDogWarning(detectedLabels, isWebcamMode = false) {
        const key = `${isWebcamMode ? 'cam' : 'img'}:${(detectedLabels || []).join(',')}`;
        if (isWebcamMode && lastWebcamNoticeKey === key) return;
        lastWebcamNoticeKey = key;

        resultsBox.style.display = 'block';
        const seenText = detectedLabels && detectedLabels.length > 0
            ? `（畫面中較像：${detectedLabels.map(escapeHtml).join('、')}）`
            : '';

        predictionsList.innerHTML = `
            <div class="ai-uncertain-alert is-strong">
                <i class="fas fa-shield-alt"></i>
                <div>
                    <strong>${isWebcamMode ? '鏡頭畫面中尚未偵測到狗狗' : '未偵測到狗狗（已攔截非犬隻圖片）'}</strong>
                    <p>${isWebcamMode
                        ? `請將鏡頭對準毛孩全身或清晰臉部${seenText}；偵測到狗狗後將自動顯示品種分析。`
                        : `系統前置偵測未在圖片中找到犬隻輪廓${seenText}，可能是風景、天空、物品或特寫角度過近，已略過品種猜測以避免誤判。`
                    }</p>
                </div>
            </div>
            ${buildSupportedBreedsHtml()}`;

        breedLinkWrap.innerHTML = `
            <button type="button" class="ai-force-btn" id="aiForcePredictBtn">
                <i class="fas fa-dog"></i> ${isWebcamMode ? '畫面裡真的是狗狗？暫時略過守門員辨識' : '這張其實是狗狗？仍要強制進行品種辨識'}
            </button>`;

        const forceBtn = document.getElementById('aiForcePredictBtn');
        if (forceBtn) {
            forceBtn.addEventListener('click', async () => {
                if (isWebcamMode) {
                    forceWebcamPredict = true;
                    lastWebcamNoticeKey = '';
                    return;
                }
                try {
                    const loadedModel = await ensureModelLoaded();
                    showStatus('正在強制進行品種辨識...');
                    const prediction = await loadedModel.predict(previewImg);
                    hideStatus();
                    renderPredictions(prediction);
                } catch (err) {
                    console.error('強制辨識失敗:', err);
                    showStatus('辨識過程發生錯誤，請換一張清晰照片再試一次。', true);
                }
            });
        }
    }

    function renderPredictions(predictions) {
        if (!predictions || predictions.length === 0) return;
        lastWebcamNoticeKey = '';
        const sorted = [...predictions]
            .sort((a, b) => b.probability - a.probability)
            .slice(0, 3);

        const top = sorted[0];
        const second = sorted[1] || { probability: 0 };
        const topProb = top ? top.probability : 0;
        const margin = topProb - second.probability;
        const isVeryUncertain = topProb < CONFIDENCE_LOW;
        const isUncertain = topProb < CONFIDENCE_HIGH || margin < MARGIN_THRESHOLD;

        resultsBox.style.display = 'block';

        let noticeHtml = '';
        if (isVeryUncertain) {
            noticeHtml = `
                <div class="ai-uncertain-alert is-strong">
                    <i class="fas fa-exclamation-triangle"></i>
                    <div>
                        <strong>無法確定品種（可能非內建 16 種犬種）</strong>
                        <p>最高相似度僅 ${(topProb * 100).toFixed(1)}%，這張照片可能是其他未收錄犬種，或角度／光線不夠清晰。以下僅列出外觀最接近的參考項目。</p>
                    </div>
                </div>`;
        } else if (isUncertain) {
            noticeHtml = `
                <div class="ai-uncertain-alert">
                    <i class="fas fa-info-circle"></i>
                    <div>
                        <strong>辨識特徵較接近多種犬種（僅供參考）</strong>
                        <p>模型目前僅支援 16 種常見犬種；若毛孩是其他未收錄品種，系統會從這 16 種中挑選外觀最相近者。</p>
                    </div>
                </div>`;
        }

        const barsHtml = sorted.map((item, idx) => {
            const pct = (item.probability * 100).toFixed(1);
            const rowClass = isUncertain
                ? (idx === 0 ? 'is-uncertain-top' : '')
                : (idx === 0 ? 'is-top' : (idx === 1 ? 'is-second' : ''));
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

        predictionsList.innerHTML = noticeHtml + barsHtml + buildSupportedBreedsHtml();

        if (isVeryUncertain) {
            breedLinkWrap.innerHTML = `
                <a href="forum.html?action=new" class="ai-breed-link-btn is-secondary">
                    <i class="fas fa-comments"></i> 找不到符合品種？去討論區發文請大家幫忙認親 <i class="fas fa-arrow-right"></i>
                </a>`;
        } else if (top && top.probability >= CONFIDENCE_LOW) {
            const focusTarget = BREED_FOCUS_MAP[top.className];
            const primaryBtn = focusTarget
                ? `<a href="breeds.html?focus=${encodeURIComponent(focusTarget)}" class="ai-breed-link-btn">
                        <i class="fas fa-book-open"></i> ${isUncertain ? '參考' : '查看'}「${escapeHtml(top.className)}」品種百科 <i class="fas fa-arrow-right"></i>
                   </a>`
                : `<a href="forum.html?q=${encodeURIComponent(top.className)}" class="ai-breed-link-btn is-secondary">
                        <i class="fas fa-comments"></i> 百科籌備中，去討論區聊聊「${escapeHtml(top.className)}」 <i class="fas fa-arrow-right"></i>
                   </a>`;
            const askBtn = isUncertain
                ? `<a href="forum.html?action=new" class="ai-breed-link-btn is-secondary" style="margin-top:6px;">
                        <i class="fas fa-question-circle"></i> 覺得不像？去討論區詢問毛孩家長
                   </a>`
                : '';
            breedLinkWrap.innerHTML = primaryBtn + askBtn;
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
    // 2. 上傳照片辨識與取消重置流程（先經 COCO-SSD 確認畫面含狗）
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
            if (resultsBox) resultsBox.style.display = 'none';

            try {
                const loadedModel = await ensureModelLoaded();
                await new Promise((resolve) => {
                    if (previewImg.complete && previewImg.naturalWidth > 0) return resolve();
                    previewImg.onload = () => resolve();
                });

                showStatus('正在檢查畫面中是否包含狗狗...');
                const dogCheck = await detectDogInSource(previewImg);
                if (!dogCheck.hasDog) {
                    hideStatus();
                    renderNoDogWarning(dogCheck.detectedLabels, false);
                    return;
                }

                showStatus('已偵測到狗狗，正在辨識品種...');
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
        forceWebcamPredict = false;
        lastWebcamNoticeKey = '';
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
    // 3. 即時鏡頭辨識流程 (含犬隻守門員與防重疊推論鎖)
    // =========================================================
    async function startWebcam() {
        if (isWebcamRunning) return;
        startWebcamBtn.disabled = true;
        forceWebcamPredict = false;
        lastWebcamNoticeKey = '';

        try {
            await ensureModelLoaded();
            showStatus('正在初始化犬隻防誤判守門員...');
            await ensureDogDetectorLoaded();
            showStatus('正在請求鏡頭權限...');

            const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
            const flip = !isMobile;
            webcam = new window.tmImage.Webcam(224, 224, flip);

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

        if (!isWebcamPredicting && (!lastPredictTs || timestamp - lastPredictTs >= 380)) {
            lastPredictTs = timestamp;
            isWebcamPredicting = true;
            try {
                if (!forceWebcamPredict && dogDetector) {
                    const dogCheck = await detectDogInSource(webcam.canvas);
                    if (!isWebcamRunning) return;
                    if (!dogCheck.hasDog) {
                        renderNoDogWarning(dogCheck.detectedLabels, true);
                        return;
                    }
                }
                const prediction = await model.predict(webcam.canvas);
                if (isWebcamRunning) renderPredictions(prediction);
            } catch (e) {
                console.error(e);
            } finally {
                isWebcamPredicting = false;
            }
        }
        rafId = window.requestAnimationFrame(webcamLoop);
    }

    function stopWebcam() {
        isWebcamRunning = false;
        isWebcamPredicting = false;
        forceWebcamPredict = false;
        lastWebcamNoticeKey = '';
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

    window.addEventListener('beforeunload', stopWebcam);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden && isWebcamRunning) stopWebcam();
    });
});
