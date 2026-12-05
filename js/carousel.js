// =========================================================
// 首頁橫幅輪播引擎 (js/carousel.js)
// 支援：手動操作重置計時、懸停暫停、圓點指示器、手機/平板左右觸控滑動、
//       精準區分「點擊開啟新分頁」與「滑動切換／垂直捲動防誤觸」
// =========================================================
document.addEventListener('DOMContentLoaded', () => {
    const container = document.querySelector('.carousel-container');
    const track = document.getElementById('carousel-track');
    const slideLinks = document.querySelectorAll('.carousel-slide-link');
    const slides = slideLinks.length > 0 ? slideLinks : document.querySelectorAll('.carousel-slide');
    const prevBtn = document.getElementById('prev-btn');
    const nextBtn = document.getElementById('next-btn');
    const dotsContainer = document.getElementById('carousel-dots');

    if (!container || !track || slides.length === 0) return;

    let currentIndex = 0;
    let autoPlayTimer = null;
    const AUTO_PLAY_MS = 5000; // 5 秒自動切換

    // 觸控與滑鼠拖曳偵測狀態（確保手機滑動或捲動頁面時絕不誤觸超連結）
    let isDragging = false;
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;
    let deltaX = 0;
    let isHorizontalSwipe = null;
    let hasTouchMoved = false;
    let isMultiTouch = false;
    let suppressClickUntil = 0;

    let mouseStartX = 0;
    let mouseStartY = 0;
    let hasMouseDragged = false;

    const TAP_MOVE_THRESHOLD = 10; // 移動超過 10px 即視為滑動/捲動，不觸發跳轉

    // 1. 動態建立底部可點擊指示圓點
    const dots = [];
    if (dotsContainer) {
        dotsContainer.innerHTML = '';
        slides.forEach((_, idx) => {
            const dot = document.createElement('button');
            dot.type = 'button';
            dot.className = idx === 0 ? 'dot active' : 'dot';
            dot.setAttribute('aria-label', `切換至第 ${idx + 1} 張橫幅`);
            dot.addEventListener('click', (e) => {
                e.stopPropagation();
                goToSlide(idx, true);
            });
            dotsContainer.appendChild(dot);
            dots.push(dot);
        });
    }

    // 2. 更新畫面位置與圓點狀態
    function updateCarousel(animate = true) {
        track.style.transition = animate ? 'transform 0.45s cubic-bezier(0.25, 0.8, 0.25, 1)' : 'none';
        track.style.transform = `translateX(${-currentIndex * 100}%)`;
        dots.forEach((dot, idx) => {
            dot.classList.toggle('active', idx === currentIndex);
        });
    }

    function goToSlide(index, resetTimer = false) {
        currentIndex = (index + slides.length) % slides.length;
        updateCarousel(true);
        if (resetTimer) restartAutoPlay();
    }

    // 3. 自動輪播計時控制（手動操作即重新計算完整 5 秒）
    function startAutoPlay() {
        stopAutoPlay();
        autoPlayTimer = setInterval(() => {
            goToSlide(currentIndex + 1, false);
        }, AUTO_PLAY_MS);
    }

    function stopAutoPlay() {
        if (autoPlayTimer) {
            clearInterval(autoPlayTimer);
            autoPlayTimer = null;
        }
    }

    function restartAutoPlay() {
        stopAutoPlay();
        startAutoPlay();
    }

    // 4. 左右按鈕點擊（明確回饋並重置倒數）
    if (nextBtn) {
        nextBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            goToSlide(currentIndex + 1, true);
        });
    }

    if (prevBtn) {
        prevBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            goToSlide(currentIndex - 1, true);
        });
    }

    // 5. 電腦版滑鼠移入暫停、移出恢復，並防止拖曳圖片誤觸連結
    container.addEventListener('mouseenter', stopAutoPlay);
    container.addEventListener('mouseleave', startAutoPlay);

    container.addEventListener('mousedown', (e) => {
        mouseStartX = e.clientX;
        mouseStartY = e.clientY;
        hasMouseDragged = false;
    });

    container.addEventListener('mousemove', (e) => {
        if (e.buttons !== 1) return;
        if (Math.abs(e.clientX - mouseStartX) > 6 || Math.abs(e.clientY - mouseStartY) > 6) {
            hasMouseDragged = true;
        }
    });

    // 6. 手機與平板觸控左右滑動（保留垂直捲動頁面 + 精準辨別點選與滑動）
    container.addEventListener('touchstart', (e) => {
        // 若點在左右按鈕或圓點上，不進入輪播拖曳狀態
        if (e.target.closest('.carousel-btn') || e.target.closest('.carousel-dots')) {
            isDragging = false;
            return;
        }
        if (e.touches.length !== 1) {
            isMultiTouch = true;
            hasTouchMoved = true;
            isDragging = false;
            return;
        }
        stopAutoPlay();
        isDragging = true;
        isMultiTouch = false;
        hasTouchMoved = false;
        isHorizontalSwipe = null;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        touchStartTime = Date.now();
        deltaX = 0;
    }, { passive: true });

    container.addEventListener('touchmove', (e) => {
        if (e.touches.length !== 1) {
            isMultiTouch = true;
            hasTouchMoved = true;
            return;
        }
        if (!isDragging) return;

        const currentX = e.touches[0].clientX;
        const currentY = e.touches[0].clientY;
        const diffX = currentX - touchStartX;
        const diffY = currentY - touchStartY;

        if (Math.abs(diffX) > TAP_MOVE_THRESHOLD || Math.abs(diffY) > TAP_MOVE_THRESHOLD) {
            hasTouchMoved = true;
        }

        // 首次移動判斷使用者意圖是「左右換圖」還是「上下滑網頁」
        if (isHorizontalSwipe === null) {
            if (Math.abs(diffX) > Math.abs(diffY) && Math.abs(diffX) > 8) {
                isHorizontalSwipe = true;
            } else if (Math.abs(diffY) > 8) {
                isHorizontalSwipe = false;
            }
        }

        if (isHorizontalSwipe) {
            deltaX = diffX;
            const containerWidth = container.offsetWidth || 1;
            const percentDelta = (deltaX / containerWidth) * 100;
            track.style.transition = 'none';
            track.style.transform = `translateX(${(-currentIndex * 100) + percentDelta}%)`;
        }
    }, { passive: true });

    container.addEventListener('touchend', (e) => {
        if (!isDragging) return;
        isDragging = false;

        const touchDuration = Date.now() - touchStartTime;
        const endTouch = e.changedTouches && e.changedTouches[0];
        if (endTouch) {
            const finalDiffX = Math.abs(endTouch.clientX - touchStartX);
            const finalDiffY = Math.abs(endTouch.clientY - touchStartY);
            if (finalDiffX > TAP_MOVE_THRESHOLD || finalDiffY > TAP_MOVE_THRESHOLD) {
                hasTouchMoved = true;
            }
        }

        // 只要發生滑動、雙指操作或長按 (> 550ms)，就鎖住隨後產生的 click 事件，避免誤開連結
        if (hasTouchMoved || isMultiTouch || touchDuration > 550) {
            suppressClickUntil = Date.now() + 450;
        }

        if (isHorizontalSwipe) {
            const threshold = Math.min(container.offsetWidth * 0.15, 60);
            if (deltaX < -threshold) {
                goToSlide(currentIndex + 1, true);
            } else if (deltaX > threshold) {
                goToSlide(currentIndex - 1, true);
            } else {
                updateCarousel(true);
                startAutoPlay();
            }
        } else {
            startAutoPlay();
        }

        isHorizontalSwipe = null;
        deltaX = 0;
    }, { passive: true });

    container.addEventListener('touchcancel', () => {
        isDragging = false;
        isHorizontalSwipe = null;
        hasTouchMoved = true;
        suppressClickUntil = Date.now() + 450;
        updateCarousel(true);
        startAutoPlay();
    }, { passive: true });

    // 7. 嚴格攔截非完整點選的連結跳轉（手機滑動/捲動/長按皆不跳轉，明確點選才開新分頁）
    slideLinks.forEach((link, idx) => {
        link.addEventListener('click', (e) => {
            if (
                hasTouchMoved ||
                isMultiTouch ||
                hasMouseDragged ||
                Date.now() < suppressClickUntil ||
                idx !== currentIndex
            ) {
                e.preventDefault();
                e.stopPropagation();
                return;
            }
            // 明確點選跳轉時重置輪播倒數
            restartAutoPlay();
        });
    });

    // 分頁切換至背景時暫停計時，切回時恢復
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            stopAutoPlay();
        } else {
            startAutoPlay();
        }
    });

    updateCarousel(false);
    startAutoPlay();
});
