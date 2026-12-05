// =========================================================
// 首頁橫幅輪播引擎 (js/carousel.js)
// 支援：手動操作重置計時、懸停暫停、圓點指示器、手機/平板左右觸控滑動
// =========================================================
document.addEventListener('DOMContentLoaded', () => {
    const container = document.querySelector('.carousel-container');
    const track = document.getElementById('carousel-track');
    const slides = document.querySelectorAll('.carousel-slide');
    const prevBtn = document.getElementById('prev-btn');
    const nextBtn = document.getElementById('next-btn');
    const dotsContainer = document.getElementById('carousel-dots');

    if (!container || !track || slides.length === 0) return;

    let currentIndex = 0;
    let autoPlayTimer = null;
    const AUTO_PLAY_MS = 5000; // 拉長至 5 秒，給予足夠閱讀時間

    // 觸控拖曳狀態
    let isDragging = false;
    let touchStartX = 0;
    let touchStartY = 0;
    let deltaX = 0;
    let isHorizontalSwipe = null;

    // 1. 動態建立底部可點擊指示圓點
    const dots = [];
    if (dotsContainer) {
        dotsContainer.innerHTML = '';
        slides.forEach((_, idx) => {
            const dot = document.createElement('button');
            dot.type = 'button';
            dot.className = idx === 0 ? 'dot active' : 'dot';
            dot.setAttribute('aria-label', `切換至第 ${idx + 1} 張橫幅`);
            dot.addEventListener('click', () => {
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

    // 5. 電腦版滑鼠移入暫停、移出恢復
    container.addEventListener('mouseenter', stopAutoPlay);
    container.addEventListener('mouseleave', startAutoPlay);

    // 6. 手機與平板觸控左右滑動（保留垂直捲動頁面不卡手）
    container.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) return;
        stopAutoPlay();
        isDragging = true;
        isHorizontalSwipe = null;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        deltaX = 0;
    }, { passive: true });

    container.addEventListener('touchmove', (e) => {
        if (!isDragging || e.touches.length !== 1) return;
        const currentX = e.touches[0].clientX;
        const currentY = e.touches[0].clientY;
        const diffX = currentX - touchStartX;
        const diffY = currentY - touchStartY;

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

    container.addEventListener('touchend', () => {
        if (!isDragging) return;
        isDragging = false;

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
