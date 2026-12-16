// =========================================================
// 毛孩交流討論區核心引擎 (js/forum.js)
// 涵蓋：WebP 自動轉檔、多圖上傳(最多20張)、全裝置 IG 滑動輪播(5 顆動態圓點＋桌機縮圖列)、
//       多圖燈箱(右上角順序標示＋滑動)、外部連結縮圖與站內展開播放器(YT/Drive/Vimeo/IG/TikTok/FB/X/Threads/影片檔)、
//       圖文＋連結左右等高並排、全裝置下滑縮小吸頂列、留言預設預覽/隱藏/排序/3px枝線、
//       智慧刪除、個人足跡、懸浮回到頂端、智慧重整回頂端(僅異常卡頓保留原位)
// =========================================================

(function initEarlyScrollControl() {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
})();

document.addEventListener('DOMContentLoaded', () => {
    const db = (typeof supabaseClient !== 'undefined')
        ? supabaseClient
        : window.supabase.createClient(
            'https://lgmldvqahmldeiqnghxx.supabase.co',
            'sb_publishable_mOxugRr-BiPlt2zujAvqeA_W3x7IwN1'
        );

    const MAX_UPLOAD_IMAGES = 20;
    const PREVIEW_THREADS_LIMIT = 1;
    const PREVIEW_REPLIES_LIMIT = 1;
    const SCROLL_STALL_KEY = 'forum_stall_restore_y';

    // =========================================================
    // 0. 智慧重整回頂端（偵測到異常卡頓才保留原位，正常重整回到最上方）
    // =========================================================
    let pendingStallScrollY = null;
    (function setupSmartScrollRestoration() {
        const params = new URLSearchParams(window.location.search);
        const hasJump = Boolean(params.get('post') || params.get('q') || window.location.hash);
        try {
            const saved = sessionStorage.getItem(SCROLL_STALL_KEY);
            sessionStorage.removeItem(SCROLL_STALL_KEY);
            if (!hasJump && saved !== null) {
                const y = parseInt(saved, 10);
                if (!Number.isNaN(y) && y > 120) pendingStallScrollY = y;
            }
        } catch (e) {}
        if (!hasJump && pendingStallScrollY === null) window.scrollTo(0, 0);

        let lastBeat = performance.now();
        let lastStallAt = 0;
        function heartbeat(now) {
            if (!document.hidden && (now - lastBeat) > 1500) lastStallAt = Date.now();
            lastBeat = now;
            window.requestAnimationFrame(heartbeat);
        }
        window.requestAnimationFrame(heartbeat);

        function onLeave() {
            try {
                if ((Date.now() - lastStallAt) < 8000 && window.scrollY > 120) {
                    sessionStorage.setItem(SCROLL_STALL_KEY, String(Math.round(window.scrollY)));
                } else {
                    sessionStorage.removeItem(SCROLL_STALL_KEY);
                }
            } catch (e) {}
        }
        window.addEventListener('pagehide', onLeave);
        window.addEventListener('beforeunload', onLeave);
    })();

    // 狀態集中管理
    const state = {
        user: null,
        profile: { nickname: '毛孩好朋友', has_pet: true },
        posts: [],
        commentsByPost: new Map(),
        allComments: [],
        userLikes: new Set(),
        userBookmarks: new Set(),
        category: 'all',
        sortBy: 'newest',
        datePreset: 'all',
        dateFrom: '',
        dateTo: '',
        activeActivityTab: 'my-posts',
        activityQuery: '',
        activitySort: 'newest',
        activityDatePreset: 'all',
        activityDateFrom: '',
        activityDateTo: '',
        expandedPosts: new Set(),
        hiddenCommentsPosts: new Set(),
        commentSortByPost: new Map(),
        selectedPostCategory: '分享',
        pendingPostImages: [],
        lightboxImages: [],
        lightboxIndex: 0
    };

    const SORT_META = {
        newest: { icon: 'fas fa-clock sort-ic-date', label: '日期：最新優先' },
        oldest: { icon: 'fas fa-history sort-ic-date', label: '日期：最舊優先' },
        likes_desc: { icon: 'fas fa-heart sort-ic-like', label: '按讚人數：最多優先' },
        likes_asc: { icon: 'far fa-heart sort-ic-like', label: '按讚人數：最少優先' },
        comments_desc: { icon: 'fas fa-comments sort-ic-comment', label: '留言數量：最多優先' },
        comments_asc: { icon: 'far fa-comments sort-ic-comment', label: '留言數量：最少優先' }
    };

    const DATE_META = {
        all: { icon: 'far fa-calendar sort-ic-date', label: '全部時間' },
        today: { icon: 'fas fa-calendar-day sort-ic-date', label: '今天' },
        '7d': { icon: 'fas fa-calendar-week sort-ic-date', label: '近 7 天' },
        '30d': { icon: 'far fa-calendar-alt sort-ic-date', label: '近 30 天' },
        custom: { icon: 'far fa-calendar-check sort-ic-comment', label: '指定日期' }
    };

    const CATEGORY_ICON = {
        '分享': 'fas fa-star',
        '提問': 'fas fa-question-circle',
        '聊天': 'fas fa-coffee',
        '求助': 'fas fa-exclamation-circle'
    };

    // DOM 參考
    const $ = (id) => document.getElementById(id);
    const postsContainer = $('forumPostsContainer');
    const forumResultInfo = $('forumResultInfo');
    const categoryPills = document.querySelectorAll('#forumCategoryPills .cat-pill');
    const backToTopBtn = $('forumBackToTop');

    const sortDropdown = $('forumSortDropdown');
    const sortTrigger = $('forumSortTrigger');
    const sortCurrentText = $('forumSortCurrentText');
    const sortMenu = $('forumSortMenu');
    const sortOptions = document.querySelectorAll('#forumSortMenu .custom-sort-option');

    const searchInput = $('forumSearchInput');
    const searchBtn = $('forumSearchBtn');
    const searchClear = $('forumSearchClear');
    const searchDropdown = $('forumSearchDropdown');
    const forumControlBar = document.querySelector('.forum-control-bar');
    const forumSearchBox = document.querySelector('.forum-search-box');
    let searchKbIndex = -1;

    const forumDateDropdown = $('forumDateDropdown');
    const forumDateTrigger = $('forumDateTrigger');
    const forumDateCurrentText = $('forumDateCurrentText');
    const forumDateMenu = $('forumDateMenu');
    const forumDateOptions = document.querySelectorAll('#forumDateMenu .custom-sort-option');
    const forumCustomDateRow = $('forumCustomDateRow');
    const forumDateFrom = $('forumDateFrom');
    const forumDateTo = $('forumDateTo');
    const forumDateClearBtn = $('forumDateClearBtn');

    const myActivityBtn = $('myActivityBtn');
    const myActivityPanel = $('myActivityPanel');
    const closeActivityBtn = $('closeActivityBtn');
    const activityTabs = document.querySelectorAll('#activityTabs .act-tab');
    const activityContentList = $('activityContentList');
    const activitySearchInput = $('activitySearchInput');
    const activitySearchClear = $('activitySearchClear');
    const activitySortDropdown = $('activitySortDropdown');
    const activitySortTrigger = $('activitySortTrigger');
    const activitySortCurrentText = $('activitySortCurrentText');
    const activitySortMenu = $('activitySortMenu');
    const activitySortOptions = document.querySelectorAll('#activitySortMenu .custom-sort-option');
    const activityDateDropdown = $('activityDateDropdown');
    const activityDateTrigger = $('activityDateTrigger');
    const activityDateCurrentText = $('activityDateCurrentText');
    const activityDateMenu = $('activityDateMenu');
    const activityDateOptions = document.querySelectorAll('#activityDateMenu .custom-sort-option');
    const activityCustomDateRow = $('activityCustomDateRow');
    const activityDateFrom = $('activityDateFrom');
    const activityDateTo = $('activityDateTo');
    const activityFilterSummary = $('activityFilterSummary');
    const activityResetFilterBtn = $('activityResetFilterBtn');

    const openNewPostBtn = $('openNewPostBtn');
    const newPostModal = $('newPostModal');
    const closeNewPostModal = $('closeNewPostModal');
    const newPostForm = $('newPostForm');
    const postCatBtns = document.querySelectorAll('#postCategorySelector .select-cat-btn');
    const postTitleInput = $('postTitleInput');
    const postContentInput = $('postContentInput');
    const postVideoInput = $('postVideoInput');
    const postAnonymousCheck = $('postAnonymousCheck');
    const postImageInput = $('postImageInput');
    const triggerPostImageBtn = $('triggerPostImageBtn');
    const postImagePreviewWrap = $('postImagePreviewWrap');
    const postImagePreviewGrid = $('postImagePreviewGrid');
    const postImageMetaText = $('postImageMetaText');
    const removePostImageBtn = $('removePostImageBtn');
    const submitNewPostBtn = $('submitNewPostBtn');

    const imageLightbox = $('imageLightbox');
    const lightboxImg = $('lightboxImg');
    const lightboxClose = $('lightboxClose');
    const lightboxPrev = $('lightboxPrev');
    const lightboxNext = $('lightboxNext');
    const lightboxCounter = $('lightboxCounter');

    // =========================================================
    // 1. 通用工具：XSS 防護、觸控偵測、IG 滑動輪播、外部連結縮圖與站內播放器
    // =========================================================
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

    function isTouchOrMobileDevice() {
        return window.matchMedia('(pointer: coarse)').matches ||
            window.matchMedia('(hover: none)').matches ||
            /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    }

    function formatCommentContentHtml(raw) {
        const str = String(raw || '');
        const m = str.match(/^(@[^\s@]{1,30})(\s[\s\S]*)$/);
        return m ? `<span class="reply-mention-tag">${escapeHtml(m[1])}</span>${escapeHtml(m[2])}` : escapeHtml(str);
    }

    function formatDateTime(iso) {
        if (!iso) return '';
        const d = new Date(iso);
        const p = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
    }

    function isSafeHttpUrl(url) {
        try {
            const u = new URL(url);
            return u.protocol === 'https:' || u.protocol === 'http:';
        } catch { return false; }
    }

    function parseImageUrls(rawVal) {
        if (!rawVal) return [];
        const str = String(rawVal).trim();
        if (!str) return [];
        if (str.charCodeAt(0) === 91) {
            try {
                const arr = JSON.parse(str);
                return Array.isArray(arr) ? arr.filter(u => typeof u === 'string' && isSafeHttpUrl(u)) : [];
            } catch { return []; }
        }
        return isSafeHttpUrl(str) ? [str] : [];
    }

    function serializeImageUrls(urls) {
        const valid = (urls || []).filter(u => typeof u === 'string' && isSafeHttpUrl(u));
        if (valid.length === 0) return null;
        return valid.length === 1 ? valid[0] : JSON.stringify(valid);
    }

    function getUrlHostname(url) {
        try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return '外部連結'; }
    }

    function buildCarouselDotsHtml(total, currentIdx = 0) {
        if (total <= 1) return '';
        const maxDots = 5;
        let start = 0;
        let end = total - 1;
        if (total > maxDots) {
            start = Math.max(0, Math.min(currentIdx - 2, total - maxDots));
            end = start + maxDots - 1;
        }
        let html = '';
        for (let i = start; i <= end; i++) {
            const isActive = i === currentIdx;
            const isEdge = total > maxDots && ((i === start && start > 0) || (i === end && end < total - 1));
            const cls = `pmc-dot${isActive ? ' active' : ''}${isEdge && !isActive ? ' is-edge' : ''}`;
            html += `<button type="button" class="${cls}" data-index="${i}" aria-label="第 ${i + 1} 張"${isActive ? ' aria-current="true"' : ''}></button>`;
        }
        return html;
    }

    function syncCarouselUI(carousel, idx) {
        if (!carousel) return;
        const total = parseInt(carousel.dataset.total || '1', 10);
        const safeIdx = Math.max(0, Math.min(idx, total - 1));
        carousel.dataset.current = String(safeIdx);

        const counter = carousel.querySelector('.pmc-counter');
        if (counter) counter.textContent = `${safeIdx + 1} / ${total}`;

        const prevBtn = carousel.querySelector('.pmc-nav.prev');
        const nextBtn = carousel.querySelector('.pmc-nav.next');
        if (prevBtn) prevBtn.style.display = safeIdx > 0 ? 'inline-flex' : 'none';
        if (nextBtn) nextBtn.style.display = safeIdx < total - 1 ? 'inline-flex' : 'none';

        const dotsWrap = carousel.querySelector('.pmc-dots');
        if (dotsWrap) dotsWrap.innerHTML = buildCarouselDotsHtml(total, safeIdx);

        const thumbsBar = carousel.querySelector('.pmc-thumbs');
        if (thumbsBar) {
            const thumbs = thumbsBar.querySelectorAll('.pmc-thumb-btn');
            thumbs.forEach((btn, i) => btn.classList.toggle('active', i === safeIdx));
            const activeThumb = thumbs[safeIdx];
            if (activeThumb) {
                const targetLeft = activeThumb.offsetLeft - (thumbsBar.clientWidth - activeThumb.offsetWidth) / 2;
                thumbsBar.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
            }
        }
    }

    function goToCarouselSlide(carousel, targetIdx) {
        if (!carousel) return;
        const total = parseInt(carousel.dataset.total || '1', 10);
        const safeIdx = Math.max(0, Math.min(targetIdx, total - 1));
        const track = carousel.querySelector('.pmc-track');
        if (track && track.clientWidth > 0) {
            track.scrollTo({ left: safeIdx * track.clientWidth, behavior: 'smooth' });
        }
        syncCarouselUI(carousel, safeIdx);
    }

    function bindPostCarousels() {
        postsContainer.querySelectorAll('.post-media-carousel .pmc-track').forEach(track => {
            if (track.dataset.carouselBound) return;
            track.dataset.carouselBound = '1';
            const carousel = track.closest('.post-media-carousel');
            let rafId = null;
            track.addEventListener('scroll', () => {
                if (rafId) return;
                rafId = requestAnimationFrame(() => {
                    rafId = null;
                    if (!track.clientWidth) return;
                    const idx = Math.round(track.scrollLeft / track.clientWidth);
                    if (String(idx) !== carousel.dataset.current) {
                        syncCarouselUI(carousel, idx);
                    }
                });
            }, { passive: true });
        });
    }

    function renderImageGalleryHtml(urls, isComment = false, showThumbs = true) {
        if (!urls || urls.length === 0) return '';
        const total = urls.length;

        // 留言附圖維持精巧橫排小縮圖（最多顯示 3 張 ＋ +N 遮罩）
        if (isComment) {
            const maxVisible = 3;
            const shown = urls.slice(0, maxVisible);
            const remaining = total - maxVisible;
            const countClass = total <= 3 ? `gallery-${total}` : 'gallery-many';
            return `
                <div class="comment-media-gallery ${countClass}" data-gallery="${escapeHtml(JSON.stringify(urls))}">
                    ${shown.map((url, idx) => `
                        <div class="gallery-tile zoomable-tile" data-index="${idx}">
                            <img src="${escapeHtml(url)}" alt="附圖 ${idx + 1}" loading="lazy">
                            ${remaining > 0 && idx === maxVisible - 1 ? `<div class="gallery-more-overlay">+${remaining}</div>` : ''}
                        </div>
                    `).join('')}
                </div>`;
        }

        // 貼文單圖：固定比例畫框 ＋ 柔和留白不裁切
        if (total === 1) {
            return `
                <div class="post-media-gallery gallery-1" data-gallery="${escapeHtml(JSON.stringify(urls))}">
                    <div class="gallery-tile zoomable-tile" data-index="0">
                        <img src="${escapeHtml(urls[0])}" alt="附圖 1" loading="lazy">
                    </div>
                </div>`;
        }

        // 貼文多圖（方案 B）：全裝置 IG 單格滑動輪播 ＋ 左右切換鍵 ＋ 最多 5 顆滑動圓點膠囊 ＋ 桌機純多圖下方迷你縮圖列
        return `
            <div class="post-media-carousel${showThumbs ? ' has-thumbs' : ''}" data-gallery="${escapeHtml(JSON.stringify(urls))}" data-total="${total}" data-current="0">
                <div class="pmc-stage">
                    <div class="pmc-track" tabindex="0" aria-label="貼文多圖輪播，共 ${total} 張">
                        ${urls.map((url, idx) => `
                            <div class="pmc-slide zoomable-tile" data-index="${idx}">
                                <img src="${escapeHtml(url)}" alt="附圖 ${idx + 1}" loading="lazy" draggable="false">
                            </div>
                        `).join('')}
                    </div>
                    <button type="button" class="pmc-nav prev" aria-label="上一張" style="display: none;"><i class="fas fa-chevron-left"></i></button>
                    <button type="button" class="pmc-nav next" aria-label="下一張"><i class="fas fa-chevron-right"></i></button>
                    <span class="pmc-counter">1 / ${total}</span>
                    <div class="pmc-dots" role="tablist" aria-label="圖片頁碼">${buildCarouselDotsHtml(total, 0)}</div>
                </div>
                ${showThumbs ? `
                    <div class="pmc-thumbs" role="listbox" aria-label="快速切換圖片縮圖">
                        ${urls.map((url, idx) => `
                            <button type="button" class="pmc-thumb-btn${idx === 0 ? ' active' : ''}" data-index="${idx}" aria-label="切換至第 ${idx + 1} 張">
                                <img src="${escapeHtml(url)}" alt="縮圖 ${idx + 1}" loading="lazy" draggable="false">
                            </button>
                        `).join('')}
                    </div>` : ''}
            </div>`;
    }

    // 外部連結縮圖快取與精巧卡片建構器
    const linkPreviewCache = new Map();
    const linkPreviewInFlight = new Set();

    function getCachedPreview(url) {
        if (linkPreviewCache.has(url)) return linkPreviewCache.get(url);
        try {
            const raw = sessionStorage.getItem('lp_cache_' + url);
            if (raw) {
                const parsed = JSON.parse(raw);
                linkPreviewCache.set(url, parsed);
                return parsed;
            }
        } catch (e) {}
        return null;
    }

    function setCachedPreview(url, meta) {
        linkPreviewCache.set(url, meta);
        try { sessionStorage.setItem('lp_cache_' + url, JSON.stringify(meta)); } catch (e) {}
    }

    // 按需載入外部官方嵌入腳本（X / Threads 共用）
    const loadedExternalScripts = new Map();
    function loadExternalScriptOnce(src, forceReload = false) {
        if (!forceReload && loadedExternalScripts.has(src)) return loadedExternalScripts.get(src);
        const p = new Promise((resolve, reject) => {
            if (forceReload) document.querySelectorAll(`script[data-dynamic-embed="${src}"]`).forEach(s => s.remove());
            const s = document.createElement('script');
            s.src = src;
            s.async = true;
            s.dataset.dynamicEmbed = src;
            s.onload = () => resolve();
            s.onerror = () => { loadedExternalScripts.delete(src); reject(new Error('載入官方嵌入腳本失敗')); };
            document.head.appendChild(s);
        });
        loadedExternalScripts.set(src, p);
        return p;
    }

    async function mountXWidget(tweetId, mountEl) {
        try {
            await loadExternalScriptOnce('https://platform.twitter.com/widgets.js');
            const twttr = window.twttr;
            if (!twttr) throw new Error('X widgets 不可用');
            if (typeof twttr.ready === 'function') await new Promise(r => twttr.ready(r));
            if (!twttr.widgets || typeof twttr.widgets.createTweet !== 'function') throw new Error('X widgets 不可用');
            mountEl.innerHTML = '';
            const rendered = await twttr.widgets.createTweet(tweetId, mountEl, { align: 'center', dnt: true, lang: 'zh-tw' });
            if (!rendered) {
                mountEl.innerHTML = '<div class="social-widget-error">無法在站內載入此 X 貼文（可能已刪除、設為不公開，或遭瀏覽器追蹤防護阻擋），請點擊下方開啟原始連結。</div>';
            }
        } catch (err) {
            mountEl.innerHTML = '<div class="social-widget-error">無法載入 X 內嵌播放器（可能受瀏覽器追蹤防護阻擋），請點擊下方開啟原始連結。</div>';
        }
    }

    async function mountThreadsWidget(cleanPermalink, mountEl) {
        mountEl.innerHTML = `
            <blockquote class="text-post-media" data-text-post-permalink="${escapeHtml(cleanPermalink)}" data-text-post-version="0" style="background:#FFF; border-radius:12px; margin:0 auto; max-width:480px; width:100%;">
                <a href="${escapeHtml(cleanPermalink)}" target="_blank" rel="noopener noreferrer" class="social-widget-loading"><i class="fas fa-spinner fa-spin"></i> 正在載入 Threads 貼文...</a>
            </blockquote>`;
        const processEmbeds = () => {
            if (window.threads?.Embeds?.process) { window.threads.Embeds.process(); return true; }
            if (window.instgrm?.Embeds?.process) { window.instgrm.Embeds.process(); return true; }
            return false;
        };
        try {
            if (processEmbeds()) return;
            const alreadyLoaded = loadedExternalScripts.has('https://www.threads.com/embed.js');
            await loadExternalScriptOnce('https://www.threads.com/embed.js', alreadyLoaded);
            processEmbeds();
        } catch (err) {
            mountEl.innerHTML = '<div class="social-widget-error">無法載入 Threads 內嵌卡片（可能受原平台權限或瀏覽器追蹤防護阻擋），請點擊下方開啟原始連結。</div>';
        }
    }

    function buildEmbedCardHtml({ cls, embedUrl, directVideo, embedWidget, tweetId, cleanPermalink, originalUrl, shape, previewUrl, previewKind, thumbUrl, providerIcon, providerGlyph, providerName, title, sub }) {
        const attrs = [
            embedUrl ? `data-embed-url="${escapeHtml(embedUrl)}"` : '',
            directVideo ? `data-direct-video="${escapeHtml(directVideo)}"` : '',
            embedWidget ? `data-embed-widget="${escapeHtml(embedWidget)}"` : '',
            tweetId ? `data-tweet-id="${escapeHtml(tweetId)}"` : '',
            cleanPermalink ? `data-clean-permalink="${escapeHtml(cleanPermalink)}"` : '',
            `data-original-url="${escapeHtml(originalUrl)}"`,
            shape ? `data-embed-shape="${shape}"` : '',
            previewUrl ? `data-preview-url="${escapeHtml(previewUrl)}" data-preview-kind="${previewKind || 'external'}"` : ''
        ].filter(Boolean).join(' ');
        const thumbImg = thumbUrl ? `<img src="${escapeHtml(thumbUrl)}" alt="${escapeHtml(providerName)} 縮圖" loading="lazy" onerror="this.style.display='none'">` : '';
        const iconHtml = providerGlyph ? `<span class="brand-glyph">${providerGlyph}</span>` : `<i class="${providerIcon}"></i>`;
        return `
            <div class="media-link-card ${cls}" ${attrs} role="button" tabindex="0" title="點擊展開播放器">
                <div class="media-link-thumb">
                    ${thumbImg}
                    <span class="media-play-badge"><i class="fas fa-play"></i></span>
                </div>
                <div class="media-link-info">
                    <span class="media-link-provider">${iconHtml} ${escapeHtml(providerName)}</span>
                    <span class="media-link-title">${escapeHtml(title)}</span>
                    <span class="media-link-sub">${escapeHtml(sub)}</span>
                </div>
            </div>`;
    }

    function renderVideoBlock(rawUrl, isCompact = false) {
        if (!rawUrl || !isSafeHttpUrl(rawUrl)) return '';
        const url = rawUrl.trim();
        const compact = isCompact ? ' is-compact' : '';
        const cached = getCachedPreview(url);
        const host = getUrlHostname(url);
        const cachedImg = (cached && cached.image && isSafeHttpUrl(cached.image)) ? cached.image : '';

        // 1. YouTube / Shorts
        const yt = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
        if (yt && yt[1]) {
            return buildEmbedCardHtml({
                cls: `is-youtube${compact}`,
                embedUrl: `https://www.youtube.com/embed/${yt[1]}?autoplay=1`,
                originalUrl: url,
                shape: /youtube\.com\/shorts\//i.test(url) ? 'vertical' : 'landscape',
                previewUrl: url,
                previewKind: 'youtube',
                thumbUrl: `https://i.ytimg.com/vi/${yt[1]}/hqdefault.jpg`,
                providerIcon: 'fab fa-youtube',
                providerName: 'YouTube',
                title: (cached && cached.title) || 'YouTube 影片（點擊直接播放）',
                sub: '點擊展開播放器'
            });
        }

        // 2. Google Drive
        const gd = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
        if (gd && gd[1]) {
            return buildEmbedCardHtml({
                cls: `is-drive${compact}`,
                embedUrl: `https://drive.google.com/file/d/${gd[1]}/preview`,
                originalUrl: url,
                shape: 'landscape',
                thumbUrl: `https://drive.google.com/thumbnail?id=${gd[1]}&sz=w480`,
                providerIcon: 'fab fa-google-drive',
                providerName: 'Google 雲端影片',
                title: '點擊直接展開預覽播放',
                sub: 'drive.google.com'
            });
        }

        // 3. Vimeo
        const vm = url.match(/vimeo\.com\/(\d+)/);
        if (vm && vm[1]) {
            return buildEmbedCardHtml({
                cls: `is-vimeo${compact}`,
                embedUrl: `https://player.vimeo.com/video/${vm[1]}?autoplay=1`,
                originalUrl: url,
                shape: 'landscape',
                previewUrl: url,
                thumbUrl: cachedImg,
                providerIcon: 'fab fa-vimeo-v',
                providerName: 'Vimeo',
                title: (cached && cached.title) || 'Vimeo 影片（點擊直接播放）',
                sub: 'vimeo.com'
            });
        }

        // 4. Instagram Reels / 貼文
        const ig = url.match(/instagram\.com\/(?:[^\/?#]+\/)?(reel|reels|p|tv)\/([a-zA-Z0-9_-]+)/i);
        if (ig && ig[2]) {
            const igType = ig[1].toLowerCase() === 'reels' ? 'reel' : ig[1].toLowerCase();
            return buildEmbedCardHtml({
                cls: `is-external is-instagram${compact}`,
                embedUrl: `https://www.instagram.com/${igType}/${ig[2]}/embed/`,
                originalUrl: url,
                shape: 'social',
                previewUrl: url,
                thumbUrl: cachedImg,
                providerIcon: 'fab fa-instagram',
                providerName: 'Instagram',
                title: (cached && cached.title) || 'Instagram 影片／貼文（點擊展開）',
                sub: '點擊展開站內播放器'
            });
        }

        // 5. TikTok 完整影片連結
        const tt = url.match(/tiktok\.com\/@[^\/?#]+\/video\/(\d+)/i) || url.match(/tiktok\.com\/.*\/video\/(\d+)/i);
        if (tt && tt[1]) {
            return buildEmbedCardHtml({
                cls: `is-external is-tiktok${compact}`,
                embedUrl: `https://www.tiktok.com/embed/v2/${tt[1]}`,
                originalUrl: url,
                shape: 'social',
                previewUrl: url,
                thumbUrl: cachedImg,
                providerIcon: 'fab fa-tiktok',
                providerName: 'TikTok',
                title: (cached && cached.title) || 'TikTok 影片（點擊展開播放）',
                sub: '點擊展開站內播放器'
            });
        }

        // 6. Facebook 影片 / Reels
        if (/facebook\.com\/(?:watch\/?\?v=\d+|reel\/\d+|[^\/?#]+\/videos\/\d+|share\/[rv]\/)/i.test(url)) {
            return buildEmbedCardHtml({
                cls: `is-external is-facebook${compact}`,
                embedUrl: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(url)}&show_text=false&t=0`,
                originalUrl: url,
                shape: /facebook\.com\/(?:reel\/|share\/r\/)/i.test(url) ? 'social' : 'landscape',
                previewUrl: url,
                thumbUrl: cachedImg,
                providerIcon: 'fab fa-facebook',
                providerName: 'Facebook',
                title: (cached && cached.title) || 'Facebook 影片（點擊展開播放）',
                sub: '點擊展開站內播放器'
            });
        }

        // 7. X (原 Twitter) 貼文／影片：官方 widgets.js 站內展開播放
        const xMatch = url.match(/(?:x\.com|twitter\.com)\/(?:[^\/?#]+\/status|i\/web\/status)\/(\d+)/i);
        if (xMatch && xMatch[1]) {
            return buildEmbedCardHtml({
                cls: `is-external is-x${compact}`,
                embedWidget: 'x',
                tweetId: xMatch[1],
                originalUrl: url,
                shape: 'widget',
                previewUrl: url,
                thumbUrl: cachedImg,
                providerGlyph: '𝕏',
                providerName: '(Twitter)',
                title: (cached && cached.title) || 'X 貼文／影片（點擊站內展開）',
                sub: '點擊展開站內貼文與播放器'
            });
        }

        // 8. Threads (threads.com / threads.net) 貼文／影片：官方 embed.js 站內展開播放
        const thMatch = url.match(/threads\.(?:net|com)\/(?:@[^\/?#]+\/post|t)\/([a-zA-Z0-9_-]+)/i);
        if (thMatch && thMatch[1]) {
            const cleanPermalink = url.split('?')[0].split('#')[0];
            return buildEmbedCardHtml({
                cls: `is-external is-threads${compact}`,
                embedWidget: 'threads',
                cleanPermalink,
                originalUrl: url,
                shape: 'widget',
                previewUrl: url,
                thumbUrl: cachedImg,
                providerGlyph: '@',
                providerName: 'Threads',
                title: (cached && cached.title) || 'Threads 貼文／影片（點擊站內展開）',
                sub: '點擊展開站內貼文與播放器'
            });
        }

        // 9. 直接影片檔 (.mp4 / .webm / .ogg)
        if (/\.(mp4|webm|ogg)(?:[?#].*)?$/i.test(url)) {
            return buildEmbedCardHtml({
                cls: `is-direct-video${compact}`,
                directVideo: url,
                originalUrl: url,
                shape: 'landscape',
                providerIcon: 'fas fa-film',
                providerName: '影片連結',
                title: '點擊直接展開播放器',
                sub: host
            });
        }

        // 10. 其他外部網站（開新分頁）
        if (cachedImg) {
            return `
                <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="media-link-card is-external${compact}">
                    <div class="media-link-thumb">
                        <img src="${escapeHtml(cachedImg)}" alt="連結縮圖" loading="lazy" onerror="this.closest('.media-link-thumb').style.display='none'">
                    </div>
                    <div class="media-link-info">
                        <span class="media-link-provider"><i class="fas fa-external-link-alt"></i> ${escapeHtml(cached.publisher || host)}</span>
                        <span class="media-link-title">${escapeHtml(cached.title || url)}</span>
                        <span class="media-link-sub">${escapeHtml(host)}</span>
                    </div>
                </a>`;
        }

        const fetchAttr = !cached ? `data-preview-url="${escapeHtml(url)}" data-preview-kind="external"` : '';
        return `
            <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="video-external-card${compact}" ${fetchAttr}>
                <i class="fas fa-play-circle" style="font-size: 20px; flex-shrink: 0;"></i>
                <span>點此開啟分享的外部連結 <i class="fas fa-external-link-alt"></i> (${escapeHtml(host)})</span>
            </a>`;
    }

    async function hydrateExternalLinkPreviews() {
        const urlsToFetch = new Map();
        postsContainer.querySelectorAll('[data-preview-url]').forEach(node => {
            const url = node.dataset.previewUrl;
            if (!url || getCachedPreview(url) || linkPreviewInFlight.has(url)) return;
            urlsToFetch.set(url, node.dataset.previewKind || 'external');
        });
        for (const [url, kind] of urlsToFetch.entries()) {
            linkPreviewInFlight.add(url);
            fetchLinkMetadata(url, kind).then(meta => {
                linkPreviewInFlight.delete(url);
                setCachedPreview(url, meta);
                applyPreviewToDom(url, meta);
            }).catch(() => {
                linkPreviewInFlight.delete(url);
                setCachedPreview(url, { image: null, title: null, publisher: null });
            });
        }
    }

    async function fetchLinkMetadata(url, kind) {
        try {
            const res = await fetch(`https://noembed.com/embed?url=${encodeURIComponent(url)}`);
            if (res.ok) {
                const json = await res.json();
                if (!json.error && (json.thumbnail_url || json.title)) {
                    return { image: json.thumbnail_url || null, title: json.title || null, publisher: json.provider_name || getUrlHostname(url) };
                }
            }
        } catch (e) {}
        if (kind === 'youtube') return { image: null, title: null, publisher: 'YouTube' };
        try {
            const res = await fetch(`https://api.microlink.io/?url=${encodeURIComponent(url)}&audio=false&video=false`);
            if (res.ok) {
                const d = (await res.json()).data;
                if (d) {
                    const img = (d.image && d.image.url) || (d.logo && d.logo.url) || null;
                    return { image: img && isSafeHttpUrl(img) ? img : null, title: d.title || null, publisher: d.publisher || getUrlHostname(url) };
                }
            }
        } catch (e) {}
        return { image: null, title: null, publisher: getUrlHostname(url) };
    }

    function applyPreviewToDom(url, meta) {
        if (!meta) return;
        Array.from(postsContainer.querySelectorAll('[data-preview-url]'))
            .filter(el => el.dataset.previewUrl === url)
            .forEach(el => {
                el.removeAttribute('data-preview-url');
                if (el.classList.contains('media-link-card')) {
                    if (meta.title) {
                        const t = el.querySelector('.media-link-title');
                        if (t) t.textContent = meta.title;
                    }
                    if (meta.image && isSafeHttpUrl(meta.image)) {
                        const box = el.querySelector('.media-link-thumb');
                        if (box && !box.querySelector('img')) {
                            const img = document.createElement('img');
                            img.src = meta.image;
                            img.alt = '連結縮圖';
                            img.loading = 'lazy';
                            box.insertBefore(img, box.firstChild);
                        }
                    }
                } else if (el.classList.contains('video-external-card') && meta.image && isSafeHttpUrl(meta.image)) {
                    const host = getUrlHostname(url);
                    const card = document.createElement('a');
                    card.href = url;
                    card.target = '_blank';
                    card.rel = 'noopener noreferrer';
                    card.className = `media-link-card is-external${el.classList.contains('is-compact') ? ' is-compact' : ''}`;
                    card.innerHTML = `
                        <div class="media-link-thumb">
                            <img src="${escapeHtml(meta.image)}" alt="連結縮圖" loading="lazy" onerror="this.closest('.media-link-thumb').style.display='none'">
                        </div>
                        <div class="media-link-info">
                            <span class="media-link-provider"><i class="fas fa-external-link-alt"></i> ${escapeHtml(meta.publisher || host)}</span>
                            <span class="media-link-title">${escapeHtml(meta.title || url)}</span>
                            <span class="media-link-sub">${escapeHtml(host)}</span>
                        </div>`;
                    el.replaceWith(card);
                }
            });
    }

    // =========================================================
    // 2. WebP 壓縮與多圖上傳／清理引擎
    // =========================================================
    async function convertImageToWebP(file, maxDim = 1280, quality = 0.8) {
        return new Promise((resolve, reject) => {
            if (!file.type.startsWith('image/')) return reject(new Error('請選擇有效的圖片檔案'));
            const reader = new FileReader();
            reader.onerror = () => reject(new Error('讀取圖片失敗'));
            reader.onload = (e) => {
                const img = new Image();
                img.onerror = () => reject(new Error('解析圖片失敗'));
                img.onload = () => {
                    let { width, height } = img;
                    if (width > maxDim || height > maxDim) {
                        if (width >= height) { height = Math.round((height * maxDim) / width); width = maxDim; }
                        else { width = Math.round((width * maxDim) / height); height = maxDim; }
                    }
                    const canvas = document.createElement('canvas');
                    canvas.width = width;
                    canvas.height = height;
                    canvas.getContext('2d').drawImage(img, 0, 0, width, height);
                    canvas.toBlob((blob) => {
                        if (!blob) return reject(new Error('WebP 轉換失敗'));
                        resolve({ blob, originalKB: Math.round(file.size / 1024), webpKB: Math.round(blob.size / 1024) });
                    }, 'image/webp', quality);
                };
                img.src = e.target.result;
            };
            reader.readAsDataURL(file);
        });
    }

    async function uploadWebPToSupabase(webpBlob) {
        if (!state.user) throw new Error('請先登入');
        const fileName = `${state.user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.webp`;
        const { error } = await db.storage.from('forum-images').upload(fileName, webpBlob, {
            contentType: 'image/webp', cacheControl: '31536000', upsert: false
        });
        if (error) throw error;
        return db.storage.from('forum-images').getPublicUrl(fileName).data.publicUrl;
    }

    async function removeImageFromStorage(rawImageVal) {
        const marker = '/storage/v1/object/public/forum-images/';
        const paths = parseImageUrls(rawImageVal)
            .map(u => { const i = u.indexOf(marker); return i === -1 ? null : decodeURIComponent(u.slice(i + marker.length)); })
            .filter(Boolean);
        if (paths.length > 0) await db.storage.from('forum-images').remove(paths).catch(() => {});
    }

    // =========================================================
    // 3. 登入狀態與資料載入
    // =========================================================
    function requireLoginPrompt() {
        alert('請先登入會員，即可發佈貼文、留言、按愛心與珍藏喔！');
        const loginBtn = $('loginBtn');
        if (loginBtn) loginBtn.click();
    }

    async function loadUserContext(session) {
        if (session && session.user) {
            state.user = session.user;
            const { data: prof } = await db.from('profiles').select('nickname, has_pet').eq('id', state.user.id).single();
            if (prof) {
                state.profile = { nickname: prof.nickname || '毛孩好朋友', has_pet: prof.has_pet !== undefined ? prof.has_pet : true };
            }
            await loadUserInteractions();
        } else {
            state.user = null;
            state.userLikes.clear();
            state.userBookmarks.clear();
        }
        renderFeed();
        if (myActivityPanel.style.display === 'block') renderMyActivity();
    }

    async function loadUserInteractions() {
        if (!state.user) return;
        const [likesRes, bmRes] = await Promise.all([
            db.from('forum_likes').select('target_type, target_id').eq('user_id', state.user.id),
            db.from('forum_bookmarks').select('target_type, target_id').eq('user_id', state.user.id)
        ]);
        state.userLikes = new Set((likesRes.data || []).map(r => `${r.target_type}:${r.target_id}`));
        state.userBookmarks = new Set((bmRes.data || []).map(r => `${r.target_type}:${r.target_id}`));
    }

    async function loadForumData() {
        const [postsRes, commentsRes] = await Promise.all([
            db.from('forum_posts').select('*').order('created_at', { ascending: false }),
            db.from('forum_comments').select('*').order('created_at', { ascending: true })
        ]);
        if (postsRes.error) {
            postsContainer.innerHTML = `<div class="forum-empty"><i class="fas fa-exclamation-triangle"></i> 載入討論區失敗：${escapeHtml(postsRes.error.message)}</div>`;
            return;
        }
        state.posts = postsRes.data || [];
        state.allComments = commentsRes.data || [];
        state.commentsByPost = new Map();
        state.allComments.forEach(c => {
            if (!state.commentsByPost.has(c.post_id)) state.commentsByPost.set(c.post_id, []);
            state.commentsByPost.get(c.post_id).push(c);
        });
        renderFeed();
        if (myActivityPanel.style.display === 'block') renderMyActivity();
        handleUrlQueryJump();
        if (pendingStallScrollY !== null) {
            const y = pendingStallScrollY;
            pendingStallScrollY = null;
            requestAnimationFrame(() => window.scrollTo(0, y));
        }
    }

    // =========================================================
    // 4. 篩選、排序與貼文／留言樹狀渲染
    // =========================================================
    let filterToggleBtn = null;

    function updateFilterToggleIndicator() {
        if (!filterToggleBtn) return;
        filterToggleBtn.classList.toggle('has-filter', state.category !== 'all' || state.datePreset !== 'all' || state.sortBy !== 'newest');
    }

    function updateDropdownUI(metaMap, val, currentEl, optionsEl, key) {
        const m = metaMap[val];
        if (!m) return false;
        if (currentEl) currentEl.innerHTML = `<i class="${m.icon}"></i> ${m.label}`;
        optionsEl.forEach(o => o.classList.toggle('active', o.dataset[key] === val));
        return true;
    }

    function setSortMode(mode) {
        if (!updateDropdownUI(SORT_META, mode, sortCurrentText, sortOptions, 'sort')) return;
        state.sortBy = mode;
        updateFilterToggleIndicator();
        renderFeed();
    }

    function setForumDatePreset(preset, shouldRender = true) {
        if (!updateDropdownUI(DATE_META, preset, forumDateCurrentText, forumDateOptions, 'date')) return;
        state.datePreset = preset;
        if (forumCustomDateRow) forumCustomDateRow.style.display = preset === 'custom' ? 'flex' : 'none';
        updateFilterToggleIndicator();
        if (shouldRender) renderFeed();
    }

    function setActivitySortMode(mode, shouldRender = true) {
        if (!updateDropdownUI(SORT_META, mode, activitySortCurrentText, activitySortOptions, 'sort')) return;
        state.activitySort = mode;
        if (shouldRender) renderMyActivity();
    }

    function setActivityDatePreset(preset, shouldRender = true) {
        if (!updateDropdownUI(DATE_META, preset, activityDateCurrentText, activityDateOptions, 'date')) return;
        state.activityDatePreset = preset;
        if (activityCustomDateRow) activityCustomDateRow.style.display = preset === 'custom' ? 'flex' : 'none';
        if (shouldRender) renderMyActivity();
    }

    function matchesDateFilter(iso, preset, fromStr, toStr) {
        if (!preset || preset === 'all') return true;
        if (!iso) return false;
        const d = new Date(iso);
        const now = new Date();
        if (preset === 'today') return d >= new Date(now.getFullYear(), now.getMonth(), now.getDate());
        if (preset === '7d') return (now - d) <= 7 * 86400000;
        if (preset === '30d') return (now - d) <= 30 * 86400000;
        if (preset === 'custom') {
            if (fromStr && d < new Date(fromStr + 'T00:00:00')) return false;
            if (toStr && d > new Date(toStr + 'T23:59:59.999')) return false;
        }
        return true;
    }

    function sortItems(list, mode, timeKey = 'created_at', likesKey = 'likes_count', commentsKey = 'comments_count') {
        const arr = [...list];
        const byTimeDesc = (a, b) => new Date(b[timeKey]) - new Date(a[timeKey]);
        if (mode === 'oldest') return arr.sort((a, b) => new Date(a[timeKey]) - new Date(b[timeKey]));
        if (mode === 'likes_desc') return arr.sort((a, b) => ((b[likesKey] || 0) - (a[likesKey] || 0)) || byTimeDesc(a, b));
        if (mode === 'likes_asc') return arr.sort((a, b) => ((a[likesKey] || 0) - (b[likesKey] || 0)) || byTimeDesc(a, b));
        if (mode === 'comments_desc') return arr.sort((a, b) => ((b[commentsKey] || 0) - (a[commentsKey] || 0)) || byTimeDesc(a, b));
        if (mode === 'comments_asc') return arr.sort((a, b) => ((a[commentsKey] || 0) - (b[commentsKey] || 0)) || byTimeDesc(a, b));
        return arr.sort(byTimeDesc);
    }

    function renderFeed() {
        let list = [...state.posts];
        if (state.category !== 'all') list = list.filter(p => !p.is_deleted && p.category === state.category);
        if (state.datePreset !== 'all') list = list.filter(p => matchesDateFilter(p.created_at, state.datePreset, state.dateFrom, state.dateTo));
        list = sortItems(list, state.sortBy);
        forumResultInfo.textContent = `共 ${list.length} 則討論話題`;

        if (list.length === 0) {
            postsContainer.innerHTML = `<div class="forum-empty"><i class="fas fa-paw"></i> 目前這個分類還沒有貼文，成為第一個分享毛孩故事的家長吧！</div>`;
            return;
        }
        postsContainer.innerHTML = list.map(renderPostCardHtml).join('');
        bindPostCarousels();
        hydrateExternalLinkPreviews();
    }

    function renderPostCardHtml(post) {
        const comments = state.commentsByPost.get(post.id) || [];
        const isExpanded = state.expandedPosts.has(post.id);
        const isOwner = state.user && state.user.id === post.user_id;
        const isLiked = state.userLikes.has(`post:${post.id}`);
        const isBookmarked = state.userBookmarks.has(`post:${post.id}`);
        const isAnonymous = Boolean(post.is_anonymous);
        const authorName = isAnonymous ? '匿名毛孩家長' : post.author_nickname;
        const badgeIcon = isAnonymous
            ? '<i class="fas fa-user-secret" title="完全匿名發佈"></i>'
            : (post.author_has_pet ? '<i class="fas fa-paw" title="毛孩家長"></i>' : '<i class="fas fa-seedling" title="準備養狗"></i>');
        const postImages = parseImageUrls(post.image_url);
        const hasBoth = postImages.length > 0 && Boolean(post.video_url);
        const isAiDemo = /展示範例/.test(`${post.title || ''} ${post.content || ''}`);

        const mediaHtml = hasBoth
            ? `<div class="post-media-duo">
                   <div class="post-media-duo-col">${renderImageGalleryHtml(postImages, false, false)}</div>
                   <div class="post-media-duo-col">${renderVideoBlock(post.video_url, true)}</div>
               </div>`
            : `${renderImageGalleryHtml(postImages, false, true)}${post.video_url ? renderVideoBlock(post.video_url, false) : ''}`;
        const aiDemoNoticeHtml = isAiDemo
            ? `<div class="ai-demo-media-note"><i class="fas fa-robot"></i> 本篇示範${postImages.length > 0 ? '圖文' : '內容'}由生成式 AI 輔助生成，僅供討論區功能展示。</div>`
            : '';

        if (post.is_deleted) {
            return `
                <article class="post-card is-soft-deleted" id="post-${post.id}" data-post-id="${post.id}">
                    <div class="deleted-placeholder"><i class="fas fa-ban"></i><span>此貼文已刪除</span></div>
                    <div class="post-actions-bar">
                        <button type="button" class="action-chip-btn toggle-comments-btn" data-post-id="${post.id}">
                            <i class="far fa-comment-dots"></i> 查看留言 (${comments.length})
                        </button>
                    </div>
                    <div class="comments-wrapper" id="comments-wrap-${post.id}" style="display: ${comments.length > 0 || isExpanded ? 'block' : 'none'};">
                        ${renderCommentsSectionHtml(post.id, comments, true, isExpanded)}
                    </div>
                </article>`;
        }

        return `
            <article class="post-card" id="post-${post.id}" data-post-id="${post.id}">
                <div class="post-card-header">
                    <div class="post-author-meta">
                        <span class="cat-badge cat-${escapeHtml(post.category)}"><i class="${CATEGORY_ICON[post.category] || 'fas fa-tag'}"></i> ${escapeHtml(post.category)}</span>
                        <span class="author-name">${badgeIcon} ${escapeHtml(authorName)}</span>
                        <span class="post-time">${formatDateTime(post.created_at)}</span>
                    </div>
                    ${isOwner ? `<button type="button" class="delete-btn delete-post-btn" data-post-id="${post.id}"><i class="far fa-trash-alt"></i> 刪除</button>` : ''}
                </div>
                <h3 class="post-title">${escapeHtml(post.title)}</h3>
                <div class="post-body-text">${escapeHtml(post.content)}</div>
                ${mediaHtml}
                <div class="post-author-meta">
                    <span class="cat-badge cat-${escapeHtml(post.category)}"><i class="${CATEGORY_ICON[post.category] || 'fas fa-tag'}"></i> ${escapeHtml(post.category)}</span>
                    ${isAiDemo ? '<span class="ai-demo-badge" title="本篇示範圖文由生成式 AI 輔助建立，僅供系統展示"><i class="fas fa-robot"></i> AI 展示範例</span>' : ''}
                    <span class="author-name">${badgeIcon} ${escapeHtml(authorName)}</span>
                    <span class="post-time">${formatDateTime(post.created_at)}</span>
                </div>
                <div class="post-body-text">${escapeHtml(post.content)}</div>
                ${mediaHtml}
                ${aiDemoNoticeHtml}
                <div class="post-actions-bar">
                    <button type="button" class="action-chip-btn like-btn ${isLiked ? 'liked' : ''}" data-type="post" data-id="${post.id}">
                        <i class="${isLiked ? 'fas' : 'far'} fa-heart"></i><span>${post.likes_count}</span>
                    </button>
                    <button type="button" class="action-chip-btn toggle-comments-btn" data-post-id="${post.id}">
                        <i class="far fa-comment-dots"></i><span>留言 (${post.comments_count})</span>
                    </button>
                    <button type="button" class="action-chip-btn bookmark-btn ${isBookmarked ? 'bookmarked' : ''}" data-type="post" data-id="${post.id}">
                        <i class="${isBookmarked ? 'fas' : 'far'} fa-bookmark"></i><span>${isBookmarked ? '已珍藏' : '珍藏'}</span>
                    </button>
                </div>
                <div class="comments-wrapper" id="comments-wrap-${post.id}" style="display: ${comments.length > 0 || isExpanded ? 'block' : 'none'};">
                    ${renderCommentsSectionHtml(post.id, comments, false, isExpanded)}
                </div>
            </article>`;
    }

    function renderCommentsSectionHtml(postId, comments, isPostDeleted, isFullExpanded) {
        const isHidden = state.hiddenCommentsPosts.has(postId);
        const rawTop = comments.filter(c => !c.parent_id);
        const repliesMap = new Map();
        comments.filter(c => c.parent_id).forEach(r => {
            if (!repliesMap.has(r.parent_id)) repliesMap.set(r.parent_id, []);
            repliesMap.get(r.parent_id).push(r);
        });

        const cSort = state.commentSortByPost.get(postId) || 'newest';
        const sortedTop = sortItems(rawTop, cSort);

        const headerBar = rawTop.length > 0 ? `
            <div class="comments-header-bar${isHidden ? ' is-hidden-state' : ''}">
                <div class="comments-header-left">
                    <span class="comments-section-title"><i class="fas fa-comments ic-green"></i> 討論留言（${comments.length} 則）</span>
                    <button type="button" class="comments-visibility-btn" data-post-id="${postId}">
                        <i class="fas ${isHidden ? 'fa-eye' : 'fa-eye-slash'}"></i> ${isHidden ? '顯示留言' : '隱藏留言'}
                    </button>
                </div>
                ${isHidden ? '' : `
                <div class="comment-sort-pills" data-post-id="${postId}">
                    <button type="button" class="comment-sort-pill ${cSort === 'newest' ? 'active' : ''}" data-csort="newest"><i class="fas fa-clock"></i> 最新</button>
                    <button type="button" class="comment-sort-pill ${cSort === 'oldest' ? 'active' : ''}" data-csort="oldest"><i class="fas fa-history"></i> 最舊</button>
                    <button type="button" class="comment-sort-pill ${cSort === 'likes_desc' ? 'active' : ''}" data-csort="likes_desc"><i class="fas fa-heart"></i> 愛心最多</button>
                    <button type="button" class="comment-sort-pill ${cSort === 'likes_asc' ? 'active' : ''}" data-csort="likes_asc"><i class="far fa-heart"></i> 愛心最少</button>
                </div>`}
            </div>` : '';

        if (isHidden && rawTop.length > 0) return headerBar;

        const collapsedTop = sortedTop.slice(0, PREVIEW_THREADS_LIMIT);
        const collapsedTotal = collapsedTop.reduce((s, c) => s + 1 + Math.min((repliesMap.get(c.id) || []).length, PREVIEW_REPLIES_LIMIT), 0);
        const visibleTop = isFullExpanded ? sortedTop : collapsedTop;
        let visibleCount = 0;

        const threadsHtml = visibleTop.length > 0
            ? `<div class="comments-list-body">
                ${visibleTop.map(c => {
                    const allR = repliesMap.get(c.id) || [];
                    const shownR = isFullExpanded ? allR : allR.slice(0, PREVIEW_REPLIES_LIMIT);
                    visibleCount += 1 + shownR.length;
                    const branch = shownR.length > 0 ? `<div class="comment-replies-branch">${shownR.map(r => renderSingleCommentHtml(r, true, isPostDeleted)).join('')}</div>` : '';
                    return `<div class="comment-thread" data-thread-id="${c.id}">${renderSingleCommentHtml(c, false, isPostDeleted)}${branch}</div>`;
                }).join('')}
               </div>`
            : `<div style="font-size:13.5px; color:#94a3b8; text-align:center; padding:6px 0 10px;">目前還沒有留言，成為第一個回應的家長吧！</div>`;

        const hiddenCount = Math.max(0, comments.length - visibleCount);
        const expandHtml = hiddenCount > 0
            ? `<button type="button" class="expand-more-comments-btn" data-post-id="${postId}" data-action="expand"><i class="fas fa-chevron-down"></i> 展開其餘 ${hiddenCount} 則留言（共 ${comments.length} 則）</button>`
            : (isFullExpanded && comments.length > collapsedTotal
                ? `<button type="button" class="expand-more-comments-btn" data-post-id="${postId}" data-action="collapse"><i class="fas fa-chevron-up"></i> 收合部分留言</button>`
                : '');

        const hint = isTouchOrMobileDevice() ? '寫下友善留言...' : '寫下友善留言...（Enter 送出 / Shift+Enter 換行）';
        const formHtml = isPostDeleted ? '' : `
            <div class="comment-composer-area">
                <form class="comment-form${rawTop.length > 0 ? ' is-collapsed' : ''}" data-post-id="${postId}" data-parent-id="">
                    <div class="comment-input-row">
                        <textarea class="comment-textarea" placeholder="${hint}" maxlength="1000" required></textarea>
                        <button type="button" class="comment-quick-expand-btn"><i class="fas fa-pen"></i> 留言</button>
                    </div>
                    <div class="comment-multi-preview" style="display: none;"></div>
                    <div class="comment-video-input-row" style="display: none;">
                        <input type="url" class="comment-video-input" placeholder="貼上影片或外部連結（選填）...">
                    </div>
                    <div class="comment-toolbar">
                        <div class="comment-media-controls">
                            <label class="comment-img-btn"><i class="fas fa-images"></i> 附圖 (最多20張)<input type="file" class="comment-img-input" accept="image/*" multiple hidden></label>
                            <button type="button" class="comment-video-toggle-btn"><i class="fas fa-link"></i> 影片/連結</button>
                            <span class="comment-img-status" style="font-size:12px; color:#047857;"></span>
                        </div>
                        <button type="submit" class="comment-submit-btn">送出留言</button>
                    </div>
                    <div class="comment-guideline-hint"><i class="fas fa-heart"></i> 友善原則：不人身攻擊、不惡意引戰；留言採會員暱稱顯示。</div>
                </form>
            </div>`;

        return headerBar + threadsHtml + expandHtml + formHtml;
    }

    function renderSingleCommentHtml(c, isReply, isPostDeleted = false) {
        <div>
            <span class="comment-author">${badgeIcon} ${escapeHtml(c.author_nickname)}</span>
            ${/展示範例/.test(c.content || '') ? '<span class="ai-demo-badge is-mini" title="生成式 AI 輔助撰寫之示範留言"><i class="fas fa-robot"></i> AI 範例</span>' : ''}
            <span class="post-time" style="margin-left:6px;">${formatDateTime(c.created_at)}</span>
        </div>
        const isOwner = state.user && state.user.id === c.user_id;
        const isLiked = state.userLikes.has(`comment:${c.id}`);
        const isBookmarked = state.userBookmarks.has(`comment:${c.id}`);
        const badgeIcon = c.author_has_pet ? '<i class="fas fa-paw" title="毛孩家長"></i>' : '<i class="fas fa-seedling" title="準備養狗"></i>';
        const threadParentId = isReply ? (c.parent_id || c.id) : c.id;
        const replyToName = isReply ? c.author_nickname : '';

        if (c.is_deleted) {
            return `<div class="comment-item ${isReply ? 'is-reply' : 'is-parent'} is-soft-deleted" id="comment-${c.id}"><div class="deleted-placeholder" style="padding:2px 0; font-size:13.5px;"><i class="fas fa-ban"></i><span>此留言已刪除</span></div></div>`;
        }

        return `
            <div class="comment-item ${isReply ? 'is-reply' : 'is-parent'}" id="comment-${c.id}" data-comment-id="${c.id}" data-post-id="${c.post_id}">
                <div class="comment-header">
                    <div>
                        <span class="comment-author">${badgeIcon} ${escapeHtml(c.author_nickname)}</span>
                        <span class="post-time" style="margin-left:6px;">${formatDateTime(c.created_at)}</span>
                    </div>
                    ${isOwner ? `<button type="button" class="delete-btn delete-comment-btn" data-comment-id="${c.id}" data-post-id="${c.post_id}" style="padding:2px 8px; font-size:11.5px;"><i class="far fa-trash-alt"></i> 刪除</button>` : ''}
                </div>
                <div class="comment-content">${formatCommentContentHtml(c.content)}</div>
                ${renderImageGalleryHtml(parseImageUrls(c.image_url), true)}
                ${c.video_url ? `<div class="comment-video-wrap">${renderVideoBlock(c.video_url, true)}</div>` : ''}
                <div class="comment-actions">
                    <button type="button" class="mini-action-btn like-btn ${isLiked ? 'liked' : ''}" data-type="comment" data-id="${c.id}"><i class="${isLiked ? 'fas' : 'far'} fa-heart"></i> ${c.likes_count}</button>
                    <button type="button" class="mini-action-btn bookmark-btn ${isBookmarked ? 'bookmarked' : ''}" data-type="comment" data-id="${c.id}"><i class="${isBookmarked ? 'fas' : 'far'} fa-bookmark"></i> ${isBookmarked ? '已珍藏' : '珍藏'}</button>
                    ${!isPostDeleted ? `<button type="button" class="mini-action-btn reply-toggle-btn" data-comment-id="${c.id}" data-parent-id="${threadParentId}" data-reply-to="${escapeHtml(replyToName)}" data-post-id="${c.post_id}"><i class="fas fa-reply"></i> 回覆</button>` : ''}
                </div>
                <div class="reply-form-container" id="reply-box-${c.id}"></div>
            </div>`;
    }

    function refreshPostCommentsArea(postId) {
        const post = state.posts.find(p => String(p.id) === String(postId));
        const wrap = $(`comments-wrap-${postId}`);
        if (!post || !wrap) return;
        wrap.style.display = 'block';
        wrap.innerHTML = renderCommentsSectionHtml(post.id, state.commentsByPost.get(post.id) || [], Boolean(post.is_deleted), state.expandedPosts.has(post.id));
        hydrateExternalLinkPreviews();
    }

    // =========================================================
    // 5. 多圖燈箱（右上角即時顯示順序＋脈衝動畫、左右切換與手機滑動）
    // =========================================================
    let counterPulseTimer = null;

    function openLightbox(images, startIdx = 0) {
        if (!images || images.length === 0) return;
        state.lightboxImages = images;
        state.lightboxIndex = Math.max(0, Math.min(startIdx, images.length - 1));
        updateLightboxView(false);
        imageLightbox.style.display = 'flex';
    }

    function updateLightboxView(pulse = false) {
        const imgs = state.lightboxImages;
        if (!imgs || imgs.length === 0) return;
        lightboxImg.style.transition = '';
        lightboxImg.style.transform = '';
        lightboxImg.src = imgs[state.lightboxIndex];
        const multi = imgs.length > 1;
        if (lightboxPrev) lightboxPrev.style.display = multi ? 'inline-flex' : 'none';
        if (lightboxNext) lightboxNext.style.display = multi ? 'inline-flex' : 'none';
        if (lightboxCounter) {
            lightboxCounter.style.display = multi ? 'inline-flex' : 'none';
            lightboxCounter.textContent = `${state.lightboxIndex + 1} / ${imgs.length}`;
            if (multi && pulse) {
                lightboxCounter.classList.remove('is-switching');
                void lightboxCounter.offsetWidth;
                lightboxCounter.classList.add('is-switching');
                clearTimeout(counterPulseTimer);
                counterPulseTimer = setTimeout(() => lightboxCounter.classList.remove('is-switching'), 420);
            }
        }
    }

    function stepLightbox(delta) {
        if (state.lightboxImages.length <= 1) return;
        state.lightboxIndex = (state.lightboxIndex + delta + state.lightboxImages.length) % state.lightboxImages.length;
        updateLightboxView(true);
    }

    if (lightboxPrev) lightboxPrev.addEventListener('click', (e) => { e.stopPropagation(); stepLightbox(-1); });
    if (lightboxNext) lightboxNext.addEventListener('click', (e) => { e.stopPropagation(); stepLightbox(1); });

    let lbStartX = 0, lbDeltaX = 0, lbSwiping = false;
    if (imageLightbox) {
        imageLightbox.addEventListener('touchstart', (e) => {
            if (e.touches.length === 1 && state.lightboxImages.length > 1) {
                lbStartX = e.touches[0].clientX;
                lbDeltaX = 0;
                lbSwiping = true;
                lightboxImg.style.transition = 'none';
            }
        }, { passive: true });
        imageLightbox.addEventListener('touchmove', (e) => {
            if (!lbSwiping || e.touches.length !== 1) return;
            lbDeltaX = e.touches[0].clientX - lbStartX;
            lightboxImg.style.transform = `translateX(${Math.max(-120, Math.min(120, lbDeltaX * 0.45))}px)`;
        }, { passive: true });
        const endSwipe = (commit) => {
            if (!lbSwiping) return;
            lbSwiping = false;
            if (commit && Math.abs(lbDeltaX) > 45) stepLightbox(lbDeltaX < 0 ? 1 : -1);
            else { lightboxImg.style.transition = 'transform 0.2s ease'; lightboxImg.style.transform = ''; }
            lbDeltaX = 0;
        };
        imageLightbox.addEventListener('touchend', () => endSwipe(true), { passive: true });
        imageLightbox.addEventListener('touchcancel', () => endSwipe(false), { passive: true });
    }

    // =========================================================
    // 6. 貼文區事件委派
    // =========================================================
    postsContainer.addEventListener('focusin', (e) => {
        const ta = e.target.closest('.comment-textarea');
        const form = ta && ta.closest('.comment-form');
        if (form && form.classList.contains('is-collapsed')) form.classList.remove('is-collapsed');
    });

    postsContainer.addEventListener('click', async (e) => {
        const quickExpand = e.target.closest('.comment-quick-expand-btn');
        if (quickExpand) {
            const form = quickExpand.closest('.comment-form');
            if (form) { form.classList.remove('is-collapsed'); form.querySelector('.comment-textarea')?.focus(); }
            return;
        }

        const visBtn = e.target.closest('.comments-visibility-btn');
        if (visBtn) {
            const id = visBtn.dataset.postId;
            state.hiddenCommentsPosts.has(id) ? state.hiddenCommentsPosts.delete(id) : state.hiddenCommentsPosts.add(id);
            refreshPostCommentsArea(id);
            return;
        }

        const cSortBtn = e.target.closest('.comment-sort-pill');
        if (cSortBtn) {
            const postId = cSortBtn.closest('.comment-sort-pills')?.dataset.postId;
            if (postId) { state.commentSortByPost.set(postId, cSortBtn.dataset.csort); refreshPostCommentsArea(postId); }
            return;
        }

        const expandBtn = e.target.closest('.expand-more-comments-btn');
        if (expandBtn) {
            const id = expandBtn.dataset.postId;
            expandBtn.dataset.action === 'expand' ? state.expandedPosts.add(id) : state.expandedPosts.delete(id);
            refreshPostCommentsArea(id);
            return;
        }

        // 點擊縮圖卡展開站內播放器 (YT/Drive/Vimeo/IG/TikTok/FB/X/Threads/直接影片檔)
        const embedCard = e.target.closest('.media-link-card[data-embed-url], .media-link-card[data-direct-video], .media-link-card[data-embed-widget]');
        if (embedCard) {
            const directUrl = embedCard.dataset.directVideo;
            const embedUrl = embedCard.dataset.embedUrl;
            const widgetType = embedCard.dataset.embedWidget;
            const origUrl = embedCard.dataset.originalUrl || directUrl || embedUrl || '';
            const shape = embedCard.dataset.embedShape || 'landscape';
            const shapeCls = shape === 'widget' ? ' is-widget' : (shape === 'social' ? ' is-social' : (shape === 'vertical' ? ' is-vertical' : ''));
            const wrap = document.createElement('div');
            wrap.className = `inline-embed-shell${shapeCls}`;

            if (widgetType === 'x' && embedCard.dataset.tweetId) {
                wrap.innerHTML = `
                    <div class="social-widget-mount"><div class="social-widget-loading"><i class="fas fa-spinner fa-spin"></i> 正在載入 X 貼文...</div></div>
                    <a href="${escapeHtml(origUrl)}" target="_blank" rel="noopener noreferrer" class="embed-fallback-bar"><span>若受平台或追蹤防護限制無法顯示，點此開啟原始連結</span><i class="fas fa-external-link-alt"></i></a>`;
                embedCard.replaceWith(wrap);
                mountXWidget(embedCard.dataset.tweetId, wrap.querySelector('.social-widget-mount'));
            } else if (widgetType === 'threads' && embedCard.dataset.cleanPermalink) {
                wrap.innerHTML = `
                    <div class="social-widget-mount"></div>
                    <a href="${escapeHtml(origUrl)}" target="_blank" rel="noopener noreferrer" class="embed-fallback-bar"><span>若受平台權限限制無法顯示，點此開啟原始連結</span><i class="fas fa-external-link-alt"></i></a>`;
                embedCard.replaceWith(wrap);
                mountThreadsWidget(embedCard.dataset.cleanPermalink, wrap.querySelector('.social-widget-mount'));
            } else if (directUrl && isSafeHttpUrl(directUrl)) {
                wrap.innerHTML = `
                    <div class="video-embed-container is-controlled"><video controls autoplay playsinline src="${escapeHtml(directUrl)}" style="width:100%; height:100%; background:#000;"></video></div>
                    <a href="${escapeHtml(origUrl)}" target="_blank" rel="noopener noreferrer" class="embed-fallback-bar"><span>無法播放嗎？點此開啟原始連結</span><i class="fas fa-external-link-alt"></i></a>`;
                embedCard.replaceWith(wrap);
            } else if (embedUrl && isSafeHttpUrl(embedUrl)) {
                wrap.innerHTML = `
                    <div class="video-embed-container is-controlled"><iframe src="${escapeHtml(embedUrl)}" title="內嵌影片播放器" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div>
                    <a href="${escapeHtml(origUrl)}" target="_blank" rel="noopener noreferrer" class="embed-fallback-bar"><span>受原平台限制無法播放？開啟原始連結</span><i class="fas fa-external-link-alt"></i></a>`;
                embedCard.replaceWith(wrap);
            }
            return;
        }

        // 貼文 IG 輪播控制（左右切換鍵、圓點、下方縮圖）
        const pmcNav = e.target.closest('.pmc-nav');
        if (pmcNav) {
            const carousel = pmcNav.closest('.post-media-carousel');
            if (carousel) {
                const cur = parseInt(carousel.dataset.current || '0', 10);
                goToCarouselSlide(carousel, cur + (pmcNav.classList.contains('next') ? 1 : -1));
            }
            return;
        }

        const pmcDot = e.target.closest('.pmc-dot');
        if (pmcDot) {
            const carousel = pmcDot.closest('.post-media-carousel');
            if (carousel) goToCarouselSlide(carousel, parseInt(pmcDot.dataset.index || '0', 10));
            return;
        }

        const pmcThumb = e.target.closest('.pmc-thumb-btn');
        if (pmcThumb) {
            const carousel = pmcThumb.closest('.post-media-carousel');
            if (carousel) goToCarouselSlide(carousel, parseInt(pmcThumb.dataset.index || '0', 10));
            return;
        }

        const tile = e.target.closest('.zoomable-tile');
        if (tile) {
            const gal = tile.closest('[data-gallery]');
            if (gal) { try { openLightbox(JSON.parse(gal.dataset.gallery), parseInt(tile.dataset.index || '0', 10)); } catch {} }
            return;
        }

        const rmCImg = e.target.closest('.comment-remove-img-btn');
        if (rmCImg) {
            const form = rmCImg.closest('.comment-form');
            const idx = parseInt(rmCImg.dataset.idx, 10);
            if (form && Array.isArray(form._webpImages) && !Number.isNaN(idx)) {
                const [rm] = form._webpImages.splice(idx, 1);
                if (rm && rm.previewUrl) URL.revokeObjectURL(rm.previewUrl);
                renderCommentPendingImages(form);
            }
            return;
        }

        const vToggle = e.target.closest('.comment-video-toggle-btn');
        if (vToggle) {
            const row = vToggle.closest('.comment-form')?.querySelector('.comment-video-input-row');
            if (row) {
                const show = row.style.display === 'none';
                row.style.display = show ? 'block' : 'none';
                vToggle.classList.toggle('active', show);
                if (show) row.querySelector('.comment-video-input')?.focus();
            }
            return;
        }

        const toggleBtn = e.target.closest('.toggle-comments-btn');
        if (toggleBtn) {
            const postId = toggleBtn.dataset.postId;
            state.hiddenCommentsPosts.delete(postId);
            state.expandedPosts.add(postId);
            refreshPostCommentsArea(postId);
            const composer = $(`comments-wrap-${postId}`)?.querySelector('.comment-composer-area .comment-form');
            if (composer) {
                composer.classList.remove('is-collapsed');
                const ta = composer.querySelector('.comment-textarea');
                if (ta) { ta.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => ta.focus(), 200); }
            }
            return;
        }

        const likeBtn = e.target.closest('.like-btn');
        if (likeBtn) {
            if (!state.user) return requireLoginPrompt();
            const { type, id } = likeBtn.dataset;
            const key = `${type}:${id}`;
            likeBtn.disabled = true;
            if (state.userLikes.has(key)) {
                const { error } = await db.from('forum_likes').delete().eq('user_id', state.user.id).eq('target_type', type).eq('target_id', id);
                if (!error) state.userLikes.delete(key);
            } else {
                const { error } = await db.from('forum_likes').insert({ user_id: state.user.id, target_type: type, target_id: id });
                if (!error) state.userLikes.add(key);
            }
            await loadForumData();
            return;
        }

        const bmBtn = e.target.closest('.bookmark-btn');
        if (bmBtn) {
            if (!state.user) return requireLoginPrompt();
            const { type, id } = bmBtn.dataset;
            const key = `${type}:${id}`;
            bmBtn.disabled = true;
            if (state.userBookmarks.has(key)) {
                const { error } = await db.from('forum_bookmarks').delete().eq('user_id', state.user.id).eq('target_type', type).eq('target_id', id);
                if (!error) state.userBookmarks.delete(key);
            } else {
                const { error } = await db.from('forum_bookmarks').insert({ user_id: state.user.id, target_type: type, target_id: id });
                if (!error) state.userBookmarks.add(key);
            }
            renderFeed();
            if (myActivityPanel.style.display === 'block') renderMyActivity();
            return;
        }

        const replyToggle = e.target.closest('.reply-toggle-btn');
        if (replyToggle) {
            if (!state.user) return requireLoginPrompt();
            const { commentId, parentId, replyTo, postId } = replyToggle.dataset;
            const box = $(`reply-box-${commentId}`);
            if (!box) return;
            if (box.innerHTML.trim() !== '') { box.innerHTML = ''; return; }
            const hint = isTouchOrMobileDevice()
                ? (replyTo ? `回覆 @${replyTo}...` : '友善回覆此留言...')
                : (replyTo ? `回覆 @${replyTo}...（Enter 送出 / Shift+Enter 換行）` : '友善回覆此留言...（Enter 送出 / Shift+Enter 換行）');
            box.innerHTML = `
                <form class="comment-form reply-form-box" data-post-id="${postId}" data-parent-id="${parentId || commentId}">
                    <div class="comment-input-row"><textarea class="comment-textarea" placeholder="${escapeHtml(hint)}" maxlength="1000" required></textarea></div>
                    <div class="comment-multi-preview" style="display: none;"></div>
                    <div class="comment-video-input-row" style="display: none;"><input type="url" class="comment-video-input" placeholder="貼上影片或外部連結（選填）..."></div>
                    <div class="comment-toolbar">
                        <div class="comment-media-controls">
                            <label class="comment-img-btn"><i class="fas fa-images"></i> 附圖 (最多20張)<input type="file" class="comment-img-input" accept="image/*" multiple hidden></label>
                            <button type="button" class="comment-video-toggle-btn"><i class="fas fa-link"></i> 影片/連結</button>
                            <span class="comment-img-status" style="font-size:12px; color:#047857;"></span>
                        </div>
                        <button type="submit" class="comment-submit-btn">送出回覆</button>
                    </div>
                </form>`;
            const ta = box.querySelector('textarea');
            if (ta) {
                if (replyTo) ta.value = `@${replyTo} `;
                ta.focus();
                ta.setSelectionRange(ta.value.length, ta.value.length);
            }
            return;
        }

        const delPostBtn = e.target.closest('.delete-post-btn');
        if (delPostBtn) {
            if (!confirm('確定要刪除這篇貼文嗎？')) return;
            const { data, error } = await db.rpc('smart_delete_post', { p_post_id: delPostBtn.dataset.postId });
            if (error) return alert('刪除失敗：' + error.message);
            if (data && data.old_image_url) await removeImageFromStorage(data.old_image_url);
            await loadUserInteractions();
            await loadForumData();
            return;
        }

        const delCommentBtn = e.target.closest('.delete-comment-btn');
        if (delCommentBtn) {
            if (!confirm('確定要刪除這則留言嗎？')) return;
            const { data, error } = await db.rpc('smart_delete_comment', { p_comment_id: delCommentBtn.dataset.commentId });
            if (error) return alert('刪除失敗：' + error.message);
            if (data && data.old_image_url) await removeImageFromStorage(data.old_image_url);
            await loadUserInteractions();
            await loadForumData();
        }
    });

    function renderCommentPendingImages(form) {
        const previewEl = form.querySelector('.comment-multi-preview');
        const statusEl = form.querySelector('.comment-img-status');
        const list = form._webpImages || [];
        if (!previewEl || !statusEl) return;
        if (list.length === 0) { previewEl.style.display = 'none'; previewEl.innerHTML = ''; statusEl.textContent = ''; return; }
        const totalKB = list.reduce((s, x) => s + x.webpKB, 0);
        previewEl.style.display = 'flex';
        previewEl.innerHTML = list.map((item, idx) => `
            <div class="multi-preview-item">
                <img src="${item.previewUrl}" alt="預覽 ${idx + 1}">
                <span class="multi-preview-order">${idx + 1}</span>
                <button type="button" class="multi-preview-remove comment-remove-img-btn" data-idx="${idx}" title="移除此張">×</button>
            </div>`).join('');
        statusEl.innerHTML = `<i class="fas fa-check-circle"></i> 已選 ${list.length}/${MAX_UPLOAD_IMAGES} 張 (WebP 共 ${totalKB}KB)`;
    }

    postsContainer.addEventListener('change', async (e) => {
        const imgInput = e.target.closest('.comment-img-input');
        if (!imgInput || !imgInput.files || imgInput.files.length === 0) return;
        const form = imgInput.closest('.comment-form');
        const statusEl = form.querySelector('.comment-img-status');
        if (!Array.isArray(form._webpImages)) form._webpImages = [];
        const slots = MAX_UPLOAD_IMAGES - form._webpImages.length;
        if (slots <= 0) { alert(`每則留言最多可附加 ${MAX_UPLOAD_IMAGES} 張圖片喔！`); imgInput.value = ''; return; }
        const files = Array.from(imgInput.files).slice(0, slots);
        if (imgInput.files.length > slots) alert(`已達上限 ${MAX_UPLOAD_IMAGES} 張，本次將為您加入前 ${slots} 張圖片。`);
        statusEl.textContent = `正在轉換 ${files.length} 張 WebP...`;
        for (const file of files) {
            try {
                const res = await convertImageToWebP(file);
                form._webpImages.push({ blob: res.blob, previewUrl: URL.createObjectURL(res.blob), originalKB: res.originalKB, webpKB: res.webpKB });
            } catch (err) { alert(`${file.name} 轉換失敗：${err.message}`); }
        }
        imgInput.value = '';
        renderCommentPendingImages(form);
    });

    postsContainer.addEventListener('keydown', (e) => {
        const pmcTrack = e.target.closest('.pmc-track');
        if (pmcTrack && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
            e.preventDefault();
            const carousel = pmcTrack.closest('.post-media-carousel');
            if (carousel) {
                const cur = parseInt(carousel.dataset.current || '0', 10);
                goToCarouselSlide(carousel, cur + (e.key === 'ArrowRight' ? 1 : -1));
            }
            return;
        }
        const cardBtn = e.target.closest('.media-link-card[role="button"]');
        if (cardBtn && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); cardBtn.click(); return; }
        if (isTouchOrMobileDevice() || e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
        const ta = e.target.closest('.comment-textarea');
        if (!ta) return;
        e.preventDefault();
        ta.closest('.comment-form')?.requestSubmit();
    });

    postsContainer.addEventListener('submit', async (e) => {
        const form = e.target.closest('.comment-form');
        if (!form) return;
        e.preventDefault();
        if (!state.user) return requireLoginPrompt();

        const postId = form.dataset.postId;
        const parentId = form.dataset.parentId || null;
        const content = form.querySelector('.comment-textarea').value.trim();
        const videoUrl = (form.querySelector('.comment-video-input')?.value || '').trim();
        const submitBtn = form.querySelector('.comment-submit-btn');

        if (!content) return;
        if (videoUrl && !isSafeHttpUrl(videoUrl)) return alert('連結格式錯誤，請貼上以 https:// 開頭的正確分享連結！');

        submitBtn.disabled = true;
        submitBtn.textContent = '送出中...';
        try {
            const urls = [];
            if (Array.isArray(form._webpImages)) {
                for (let i = 0; i < form._webpImages.length; i++) {
                    submitBtn.textContent = `上傳圖片 (${i + 1}/${form._webpImages.length})...`;
                    urls.push(await uploadWebPToSupabase(form._webpImages[i].blob));
                }
            }
            const { error } = await db.from('forum_comments').insert({
                post_id: postId, parent_id: parentId, user_id: state.user.id,
                author_nickname: state.profile.nickname, author_has_pet: state.profile.has_pet,
                content, image_url: serializeImageUrls(urls), video_url: videoUrl || null
            });
            if (error) throw error;
            if (Array.isArray(form._webpImages)) {
                form._webpImages.forEach(x => x.previewUrl && URL.revokeObjectURL(x.previewUrl));
                form._webpImages = [];
            }
            state.hiddenCommentsPosts.delete(postId);
            state.expandedPosts.add(postId);
            await loadForumData();
        } catch (err) {
            alert('留言失敗：' + err.message);
            submitBtn.disabled = false;
            submitBtn.textContent = '送出留言';
        }
    });

    // =========================================================
    // 7. 發佈新貼文流程 (最多 20 張 WebP 壓縮上傳)
    // =========================================================
    postCatBtns.forEach(btn => btn.addEventListener('click', () => {
        postCatBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.selectedPostCategory = btn.dataset.cat;
    }));

    openNewPostBtn.addEventListener('click', () => {
        if (!state.user) return requireLoginPrompt();
        newPostModal.style.display = 'flex';
        postTitleInput.focus();
    });
    closeNewPostModal.addEventListener('click', () => { newPostModal.style.display = 'none'; });
    triggerPostImageBtn.addEventListener('click', () => postImageInput.click());

    function renderPostPendingImages() {
        const list = state.pendingPostImages;
        if (!postImagePreviewWrap || !postImagePreviewGrid) return;
        if (list.length === 0) {
            postImagePreviewWrap.style.display = 'none';
            postImagePreviewGrid.innerHTML = '';
            postImageMetaText.textContent = '';
            return;
        }
        const origKB = list.reduce((s, x) => s + x.originalKB, 0);
        const webpKB = list.reduce((s, x) => s + x.webpKB, 0);
        postImagePreviewWrap.style.display = 'block';
        postImagePreviewGrid.innerHTML = list.map((item, idx) => `
            <div class="multi-preview-item">
                <img src="${item.previewUrl}" alt="待上傳圖片 ${idx + 1}">
                <span class="multi-preview-order">${idx + 1}</span>
                <button type="button" class="multi-preview-remove post-remove-img-btn" data-idx="${idx}" title="移除此張">×</button>
            </div>`).join('');
        postImageMetaText.innerHTML = `<i class="fas fa-check-circle"></i> 已選 ${list.length}/${MAX_UPLOAD_IMAGES} 張 · WebP：${origKB} KB → ${webpKB} KB`;
    }

    if (postImagePreviewGrid) {
        postImagePreviewGrid.addEventListener('click', (e) => {
            const btn = e.target.closest('.post-remove-img-btn');
            if (!btn) return;
            const idx = parseInt(btn.dataset.idx, 10);
            if (!Number.isNaN(idx) && state.pendingPostImages[idx]) {
                const [rm] = state.pendingPostImages.splice(idx, 1);
                if (rm && rm.previewUrl) URL.revokeObjectURL(rm.previewUrl);
                renderPostPendingImages();
            }
        });
    }

    postImageInput.addEventListener('change', async () => {
        if (!postImageInput.files || postImageInput.files.length === 0) return;
        const slots = MAX_UPLOAD_IMAGES - state.pendingPostImages.length;
        if (slots <= 0) { alert(`每篇貼文最多可上傳 ${MAX_UPLOAD_IMAGES} 張圖片喔！`); postImageInput.value = ''; return; }
        const files = Array.from(postImageInput.files).slice(0, slots);
        if (postImageInput.files.length > slots) alert(`最多支援 ${MAX_UPLOAD_IMAGES} 張圖片，本次將為您加入前 ${slots} 張。`);
        postImagePreviewWrap.style.display = 'block';
        postImageMetaText.textContent = `正在壓縮並轉換 ${files.length} 張圖片為 WebP...`;
        for (const file of files) {
            try {
                const res = await convertImageToWebP(file);
                state.pendingPostImages.push({ blob: res.blob, previewUrl: URL.createObjectURL(res.blob), originalKB: res.originalKB, webpKB: res.webpKB });
            } catch (err) { alert(`${file.name} 轉換失敗：${err.message}`); }
        }
        postImageInput.value = '';
        renderPostPendingImages();
    });

    function resetPostImagePreview() {
        state.pendingPostImages.forEach(x => x.previewUrl && URL.revokeObjectURL(x.previewUrl));
        state.pendingPostImages = [];
        postImageInput.value = '';
        renderPostPendingImages();
    }
    removePostImageBtn.addEventListener('click', resetPostImagePreview);

    if (postContentInput) {
        if (isTouchOrMobileDevice()) postContentInput.placeholder = '寫下想分享的故事、疑問或細節...';
        postContentInput.addEventListener('keydown', (e) => {
            if (isTouchOrMobileDevice() || e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
            e.preventDefault();
            newPostForm.requestSubmit();
        });
    }

    newPostForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!state.user) return requireLoginPrompt();
        const title = postTitleInput.value.trim();
        const content = postContentInput.value.trim();
        const videoUrl = postVideoInput.value.trim();
        const isAnonymous = postAnonymousCheck ? postAnonymousCheck.checked : false;
        if (!title || !content) return alert('請填寫標題與內容！');
        if (videoUrl && !isSafeHttpUrl(videoUrl)) return alert('連結格式錯誤，請貼上以 https:// 開頭的正確分享連結！');

        submitNewPostBtn.disabled = true;
        submitNewPostBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 發佈中...';
        try {
            const urls = [];
            for (let i = 0; i < state.pendingPostImages.length; i++) {
                submitNewPostBtn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> 上傳圖片 (${i + 1}/${state.pendingPostImages.length})...`;
                urls.push(await uploadWebPToSupabase(state.pendingPostImages[i].blob));
            }
            const { data, error } = await db.from('forum_posts').insert({
                user_id: state.user.id,
                author_nickname: isAnonymous ? '匿名毛孩家長' : state.profile.nickname,
                author_has_pet: state.profile.has_pet,
                is_anonymous: isAnonymous,
                category: state.selectedPostCategory,
                title, content, image_url: serializeImageUrls(urls), video_url: videoUrl || null
            }).select().single();
            if (error) throw error;
            newPostForm.reset();
            resetPostImagePreview();
            newPostModal.style.display = 'none';
            state.category = 'all';
            categoryPills.forEach(p => p.classList.toggle('active', p.dataset.category === 'all'));
            setSortMode('newest');
            await loadForumData();
            if (data && data.id) focusForumTarget('post', data.id, data.id);
        } catch (err) {
            alert('發佈失敗：' + err.message);
        } finally {
            submitNewPostBtn.disabled = false;
            submitNewPostBtn.innerHTML = '<i class="fas fa-paper-plane"></i> 立即發佈';
        }
    });

    // =========================================================
    // 8. 個人足跡專區
    // =========================================================
    function closeActivityPanel() {
        myActivityPanel.style.display = 'none';
        myActivityBtn.classList.remove('active');
    }
    myActivityBtn.addEventListener('click', () => {
        if (!state.user) return requireLoginPrompt();
        if (myActivityPanel.style.display === 'block') return closeActivityPanel();
        myActivityPanel.style.display = 'block';
        myActivityBtn.classList.add('active');
        renderMyActivity();
        myActivityPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    closeActivityBtn.addEventListener('click', closeActivityPanel);

    activityTabs.forEach(tab => tab.addEventListener('click', () => {
        activityTabs.forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        state.activeActivityTab = tab.dataset.tab;
        renderMyActivity();
    }));

    function renderMyActivity() {
        if (!state.user) return;
        const uid = state.user.id;
        const myPosts = state.posts.filter(p => p.user_id === uid && !p.is_deleted);
        const myComments = state.allComments.filter(c => c.user_id === uid && !c.is_deleted);
        const collectBySet = (setObj, commentPrefix) => {
            const arr = [];
            state.posts.forEach(p => { if (!p.is_deleted && setObj.has(`post:${p.id}`)) arr.push({ type: 'post', id: p.id, postId: p.id, title: `[${p.category}] ${p.title}`, snippet: p.content, time: p.created_at, likes: p.likes_count || 0 }); });
            state.allComments.forEach(c => { if (!c.is_deleted && setObj.has(`comment:${c.id}`)) arr.push({ type: 'comment', id: c.id, postId: c.post_id, title: `${commentPrefix} · ${c.author_nickname}`, snippet: c.content, time: c.created_at, likes: c.likes_count || 0 }); });
            return arr;
        };
        const likedItems = collectBySet(state.userLikes, '留言');
        const bookmarkedItems = collectBySet(state.userBookmarks, '珍藏留言');

        $('cntMyPosts').textContent = myPosts.length;
        $('cntMyComments').textContent = myComments.length;
        $('cntMyLikes').textContent = likedItems.length;
        $('cntMyBookmarks').textContent = bookmarkedItems.length;

        const tabMap = {
            'my-posts': myPosts.map(p => ({ type: 'post', id: p.id, postId: p.id, title: `${p.is_anonymous ? '[匿名] ' : ''}[${p.category}] ${p.title}`, snippet: p.content, time: p.created_at, likes: p.likes_count || 0 })),
            'my-comments': myComments.map(c => ({ type: 'comment', id: c.id, postId: c.post_id, title: '我的留言', snippet: c.content, time: c.created_at, likes: c.likes_count || 0 })),
            'my-likes': likedItems,
            'my-bookmarks': bookmarkedItems
        };
        const rawList = tabMap[state.activeActivityTab] || [];
        const cleanQ = state.activityQuery.trim().replace(/[\u3105-\u3129\u02CA\u02C7\u02CB\u02D9]/g, '').trim().toLowerCase();
        let displayList = rawList.filter(it => (!cleanQ || `${it.title} ${it.snippet}`.toLowerCase().includes(cleanQ)) && matchesDateFilter(it.time, state.activityDatePreset, state.activityDateFrom, state.activityDateTo));
        displayList = sortItems(displayList, state.activitySort, 'time', 'likes');

        const hasFilter = Boolean(cleanQ || state.activityDatePreset !== 'all' || state.activitySort !== 'newest');
        if (activityFilterSummary) activityFilterSummary.textContent = (cleanQ || state.activityDatePreset !== 'all') ? `符合條件：${displayList.length} / ${rawList.length} 筆紀錄` : `共 ${rawList.length} 筆紀錄`;
        if (activityResetFilterBtn) activityResetFilterBtn.style.display = hasFilter ? 'inline-flex' : 'none';

        if (displayList.length === 0) {
            activityContentList.innerHTML = `<div style="text-align:center; color:#94a3b8; padding:24px;">${rawList.length > 0 ? '沒有符合此篩選條件的足跡紀錄。' : '目前尚無相關紀錄'}</div>`;
            return;
        }
        activityContentList.innerHTML = displayList.map(it => `
            <div class="activity-item-card" data-jump-type="${it.type}" data-jump-id="${it.id}" data-jump-post="${it.postId}">
                <div style="overflow:hidden; flex:1;">
                    <div style="font-weight:700; color:#0f172a; font-size:14.5px; margin-bottom:4px;">
                        <span class="fsi-type-tag ${it.type === 'post' ? 'type-post' : 'type-comment'}">${it.type === 'post' ? '貼文' : '留言'}</span>
                        ${escapeHtml(it.title)}
                    </div>
                    <div class="fsi-snippet">${escapeHtml(it.snippet)}</div>
                    <div class="activity-item-meta"><span><i class="far fa-clock"></i>${formatDateTime(it.time)}</span><span><i class="fas fa-heart"></i>${it.likes}</span></div>
                </div>
                <span style="font-size:12px; color:#0284c7; white-space:nowrap; font-weight:bold;">前往定位 <i class="fas fa-arrow-right"></i></span>
            </div>`).join('');
    }

    activityContentList.addEventListener('click', (e) => {
        const card = e.target.closest('.activity-item-card');
        if (!card) return;
        closeActivityPanel();
        focusForumTarget(card.dataset.jumpType, card.dataset.jumpId, card.dataset.jumpPost);
    });

    // =========================================================
    // 9. 討論區搜尋與雷達掃光定位
    // =========================================================
    function buildForumSearchResults(query) {
        const q = query.trim().toLowerCase();
        if (!q) return [];
        const res = [];
        state.posts.forEach(p => { if (!p.is_deleted && `${p.category} ${p.title} ${p.content} ${p.author_nickname}`.toLowerCase().includes(q)) res.push({ type: 'post', id: p.id, postId: p.id, title: `[${p.category}] ${p.title}`, snippet: p.content }); });
        state.allComments.forEach(c => { if (!c.is_deleted && `${c.content} ${c.author_nickname}`.toLowerCase().includes(q)) res.push({ type: 'comment', id: c.id, postId: c.post_id, title: `留言 · ${c.author_nickname}`, snippet: c.content }); });
        return res.slice(0, 10);
    }

    function renderSearchDropdown() {
        const raw = searchInput.value.trim();
        const clean = raw.replace(/[\u3105-\u3129\u02CA\u02C7\u02CB\u02D9]/g, '').trim();
        searchClear.style.display = raw ? 'inline-block' : 'none';
        if (raw && !clean) return;
        searchKbIndex = -1;
        if (!clean) { searchDropdown.style.display = 'none'; searchDropdown.innerHTML = ''; return; }
        const results = buildForumSearchResults(clean);
        searchDropdown.innerHTML = results.length === 0
            ? `<div style="padding:14px; text-align:center; color:#94a3b8; font-size:13.5px;">找不到包含「${escapeHtml(clean)}」的討論內容</div>`
            : results.map((r, i) => `
                <div class="forum-search-item" data-idx="${i}" data-type="${r.type}" data-id="${r.id}" data-post-id="${r.postId}">
                    <div class="fsi-top"><span class="fsi-type-tag ${r.type === 'post' ? 'type-post' : 'type-comment'}">${r.type === 'post' ? '貼文' : '留言'}</span><span>${escapeHtml(r.title)}</span></div>
                    <div class="fsi-snippet">${escapeHtml(r.snippet)}</div>
                </div>`).join('');
        searchDropdown.style.display = 'block';
    }

    searchInput.addEventListener('input', renderSearchDropdown);
    searchInput.addEventListener('focus', renderSearchDropdown);
    searchClear.addEventListener('click', () => { searchInput.value = ''; searchClear.style.display = 'none'; searchDropdown.style.display = 'none'; searchInput.focus(); });
    searchDropdown.addEventListener('click', (e) => {
        const item = e.target.closest('.forum-search-item');
        if (!item) return;
        searchDropdown.style.display = 'none';
        searchInput.blur();
        focusForumTarget(item.dataset.type, item.dataset.id, item.dataset.postId);
    });
    searchInput.addEventListener('keydown', (e) => {
        if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
        const items = searchDropdown.querySelectorAll('.forum-search-item');
        if (e.key === 'ArrowDown' && items.length) {
            e.preventDefault();
            searchKbIndex = (searchKbIndex + 1) % items.length;
            items.forEach((el, i) => el.classList.toggle('kb-active', i === searchKbIndex));
            items[searchKbIndex]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        } else if (e.key === 'ArrowUp' && items.length) {
            e.preventDefault();
            searchKbIndex = (searchKbIndex - 1 + items.length) % items.length;
            items.forEach((el, i) => el.classList.toggle('kb-active', i === searchKbIndex));
            items[searchKbIndex]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        } else if (e.key === 'Enter') {
            if (e.isComposing || e.keyCode === 229) return;
            e.preventDefault();
            if (searchKbIndex >= 0 && items[searchKbIndex]) items[searchKbIndex].click();
            else if (items.length) items[0].click();
            else searchBtn.click();
        } else if (e.key === 'Escape') searchDropdown.style.display = 'none';
    });
    searchBtn.addEventListener('click', () => {
        const clean = searchInput.value.trim().replace(/[\u3105-\u3129\u02CA\u02C7\u02CB\u02D9]/g, '').trim();
        if (!clean) return alert('請輸入討論區搜尋關鍵字！');
        const results = buildForumSearchResults(clean);
        searchDropdown.style.display = 'none';
        searchInput.blur();
        if (results.length) focusForumTarget(results[0].type, results[0].id, results[0].postId);
        else alert(`討論區中找不到與「${clean}」相關的貼文或留言。`);
    });

    function focusForumTarget(type, targetId, postId) {
        if (state.category !== 'all') { state.category = 'all'; categoryPills.forEach(p => p.classList.toggle('active', p.dataset.category === 'all')); }
        if (state.datePreset !== 'all') {
            state.dateFrom = ''; state.dateTo = '';
            if (forumDateFrom) forumDateFrom.value = '';
            if (forumDateTo) forumDateTo.value = '';
            setForumDatePreset('all', false);
        }
        updateFilterToggleIndicator();
        if (postId) { state.hiddenCommentsPosts.delete(postId); state.expandedPosts.add(postId); }
        renderFeed();

        const el = $(type === 'comment' ? `comment-${targetId}` : `post-${targetId}`);
        if (!el) return;
        setTimeout(() => {
            const barH = forumControlBar ? forumControlBar.offsetHeight : 120;
            window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.pageYOffset - barH - 20), behavior: 'smooth' });
            setTimeout(() => {
                document.querySelectorAll('.forum-search-spotlight').forEach(n => n.classList.remove('forum-search-spotlight'));
                void el.offsetWidth;
                el.classList.add('forum-search-spotlight');
                setTimeout(() => el.classList.remove('forum-search-spotlight'), 3600);
            }, 400);
        }, 120);
    }

    function handleUrlQueryJump() {
        const params = new URLSearchParams(window.location.search);
        if (state._urlHandled) return;
        const postId = params.get('post');
        const action = params.get('action');
        const q = params.get('q');
        if (postId) {
            state._urlHandled = true;
            state.hiddenCommentsPosts.delete(postId);
            state.expandedPosts.add(postId);
            focusForumTarget('post', postId, postId);
        } else if (action === 'new') {
            state._urlHandled = true;
            if (state.user) { newPostModal.style.display = 'flex'; postTitleInput.focus(); }
            else requireLoginPrompt();
        } else if (q) {
            state._urlHandled = true;
            searchInput.value = q;
            const results = buildForumSearchResults(q);
            if (results.length) focusForumTarget(results[0].type, results[0].id, results[0].postId);
        }
    }

    // =========================================================
    // 10. 全裝置下滑自動縮小固定吸頂列、回到頂端、4 組下拉選單與初始化
    // =========================================================
    categoryPills.forEach(pill => pill.addEventListener('click', () => {
        categoryPills.forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        state.category = pill.dataset.category;
        updateFilterToggleIndicator();
        renderFeed();
    }));

    if (backToTopBtn) {
        const syncTopBtn = () => backToTopBtn.classList.toggle('visible', (window.scrollY || window.pageYOffset || 0) > 260);
        window.addEventListener('scroll', syncTopBtn, { passive: true });
        syncTopBtn();
        backToTopBtn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
    }

    // 電腦版與手機版皆支援：下滑超過 115px 自動縮小固定為單行搜尋列＋「篩選」展開鈕，回到頂部自動展開
    if (forumControlBar && forumSearchBox) {
        filterToggleBtn = document.createElement('button');
        filterToggleBtn.type = 'button';
        filterToggleBtn.id = 'forumFilterToggleBtn';
        filterToggleBtn.className = 'forum-filter-toggle-btn';
        filterToggleBtn.title = '展開或收合分類、日期與排序篩選';
        filterToggleBtn.setAttribute('aria-expanded', 'false');
        filterToggleBtn.innerHTML = '<i class="fas fa-sliders-h"></i><span class="toggle-btn-text"> 篩選</span><span class="filter-active-dot"></span>';
        forumSearchBox.appendChild(filterToggleBtn);

        filterToggleBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const exp = forumControlBar.classList.toggle('is-filter-expanded');
            filterToggleBtn.classList.toggle('active', exp);
            filterToggleBtn.setAttribute('aria-expanded', exp ? 'true' : 'false');
        });

        let isCompactSticky = false;
        function syncCompactStickyState() {
            const y = window.scrollY || window.pageYOffset || 0;
            if (!isCompactSticky && y > 115) {
                isCompactSticky = true;
                forumControlBar.classList.add('is-compact-sticky');
            } else if (isCompactSticky && y < 35) {
                isCompactSticky = false;
                forumControlBar.classList.remove('is-compact-sticky', 'is-filter-expanded');
                filterToggleBtn.classList.remove('active');
                filterToggleBtn.setAttribute('aria-expanded', 'false');
            }
        }
        window.addEventListener('scroll', syncCompactStickyState, { passive: true });
        syncCompactStickyState();
    }

    const dropdowns = [
        { d: sortDropdown, t: sortTrigger, m: sortMenu, o: sortOptions, k: 'sort', fn: setSortMode },
        { d: forumDateDropdown, t: forumDateTrigger, m: forumDateMenu, o: forumDateOptions, k: 'date', fn: (v) => setForumDatePreset(v, true) },
        { d: activitySortDropdown, t: activitySortTrigger, m: activitySortMenu, o: activitySortOptions, k: 'sort', fn: (v) => setActivitySortMode(v, true) },
        { d: activityDateDropdown, t: activityDateTrigger, m: activityDateMenu, o: activityDateOptions, k: 'date', fn: (v) => setActivityDatePreset(v, true) }
    ];

    function closeAllDropdowns(except = null) {
        dropdowns.forEach(c => {
            if (!c.d || !c.m || !c.t || (except && c.d === except)) return;
            c.d.classList.remove('open');
            c.m.style.display = 'none';
            c.t.setAttribute('aria-expanded', 'false');
        });
    }

    dropdowns.forEach(c => {
        if (!c.d || !c.t || !c.m) return;
        c.t.addEventListener('click', (e) => {
            e.stopPropagation();
            const open = c.m.style.display === 'none';
            closeAllDropdowns(open ? c.d : null);
            if (open) { c.d.classList.add('open'); c.m.style.display = 'block'; c.t.setAttribute('aria-expanded', 'true'); }
        });
        c.o.forEach(opt => opt.addEventListener('click', (e) => { e.stopPropagation(); c.fn(opt.dataset[c.k]); closeAllDropdowns(); }));
    });

    document.addEventListener('click', (e) => {
        if (!e.target.closest('#forumSearchWrapper')) searchDropdown.style.display = 'none';
        if (!e.target.closest('.custom-sort-dropdown')) closeAllDropdowns();
    });

    document.addEventListener('keydown', (e) => {
        if (imageLightbox.style.display === 'flex') {
            if (e.key === 'Escape') imageLightbox.style.display = 'none';
            else if (e.key === 'ArrowLeft') stepLightbox(-1);
            else if (e.key === 'ArrowRight') stepLightbox(1);
            return;
        }
        if (e.key === 'Escape') closeAllDropdowns();
    });

    lightboxClose.addEventListener('click', () => { imageLightbox.style.display = 'none'; });
    imageLightbox.addEventListener('click', (e) => { if (e.target === imageLightbox) imageLightbox.style.display = 'none'; });

    if (forumDateFrom) forumDateFrom.addEventListener('change', () => { state.dateFrom = forumDateFrom.value; renderFeed(); });
    if (forumDateTo) forumDateTo.addEventListener('change', () => { state.dateTo = forumDateTo.value; renderFeed(); });
    if (forumDateClearBtn) forumDateClearBtn.addEventListener('click', () => {
        state.dateFrom = ''; state.dateTo = '';
        if (forumDateFrom) forumDateFrom.value = '';
        if (forumDateTo) forumDateTo.value = '';
        setForumDatePreset('all', true);
    });

    if (activitySearchInput) activitySearchInput.addEventListener('input', () => {
        state.activityQuery = activitySearchInput.value;
        if (activitySearchClear) activitySearchClear.style.display = state.activityQuery ? 'inline-block' : 'none';
        renderMyActivity();
    });
    if (activitySearchClear) activitySearchClear.addEventListener('click', () => {
        state.activityQuery = '';
        if (activitySearchInput) { activitySearchInput.value = ''; activitySearchInput.focus(); }
        activitySearchClear.style.display = 'none';
        renderMyActivity();
    });
    if (activityDateFrom) activityDateFrom.addEventListener('change', () => { state.activityDateFrom = activityDateFrom.value; renderMyActivity(); });
    if (activityDateTo) activityDateTo.addEventListener('change', () => { state.activityDateTo = activityDateTo.value; renderMyActivity(); });
    if (activityResetFilterBtn) activityResetFilterBtn.addEventListener('click', () => {
        state.activityQuery = ''; state.activityDateFrom = ''; state.activityDateTo = '';
        if (activitySearchInput) activitySearchInput.value = '';
        if (activitySearchClear) activitySearchClear.style.display = 'none';
        if (activityDateFrom) activityDateFrom.value = '';
        if (activityDateTo) activityDateTo.value = '';
        setActivitySortMode('newest', false);
        setActivityDatePreset('all', false);
        renderMyActivity();
    });

    db.auth.onAuthStateChange((_event, session) => loadUserContext(session));
    db.auth.getSession().then(({ data }) => { loadUserContext(data.session); loadForumData(); });
});
