// =========================================================
// 毛孩交流討論區核心引擎 (js/forum.js)
// 涵蓋：WebP 自動轉檔、多圖上傳 (最多 20 張)、多圖燈箱(右上角順序標示＋手勢滑動)、
//       外部連結縮略圖預覽、留言預設顯示/他人優先、枝狀回覆連結、留言排序 (時間/愛心)、
//       智慧刪除、個人足跡、懸浮回到頂端、智慧重整回頂端 (僅異常卡頓保留原位)
// =========================================================

// 頁面載入前即先設定手動捲動恢復，避免瀏覽器預設在一般重整時強制跳回舊座標
(function initEarlyScrollControl() {
    if ('scrollRestoration' in history) {
        history.scrollRestoration = 'manual';
    }
})();

document.addEventListener('DOMContentLoaded', () => {
    const db = (typeof supabaseClient !== 'undefined')
        ? supabaseClient
        : window.supabase.createClient(
            'https://lgmldvqahmldeiqnghxx.supabase.co',
            'sb_publishable_mOxugRr-BiPlt2zujAvqeA_W3x7IwN1'
        );

    const MAX_UPLOAD_IMAGES = 20;
    const PREVIEW_THREADS_LIMIT = 1; // 貼文預設先顯示 1 串主要討論
    const PREVIEW_REPLIES_LIMIT = 1; // 單串收合預覽時預設最多顯示 1 則回覆
    const SCROLL_STALL_KEY = 'forum_stall_restore_y';

    // =========================================================
    // 0. 智慧重整回頂端（偵測到異常卡頓／凍結才保留原位，正常重整回到最上方）
    // =========================================================
    let pendingStallScrollY = null;
    (function setupSmartScrollRestoration() {
        const params = new URLSearchParams(window.location.search);
        const hasJumpTarget = Boolean(params.get('post') || params.get('q') || window.location.hash);

        try {
            const saved = sessionStorage.getItem(SCROLL_STALL_KEY);
            sessionStorage.removeItem(SCROLL_STALL_KEY);
            if (!hasJumpTarget && saved !== null) {
                const parsedY = parseInt(saved, 10);
                if (!Number.isNaN(parsedY) && parsedY > 120) {
                    pendingStallScrollY = parsedY;
                }
            }
        } catch (e) {}

        if (!hasJumpTarget && pendingStallScrollY === null) {
            window.scrollTo(0, 0);
        }

        // 心跳監測：若主執行緒單次阻塞超過 1500ms，標記為近期曾發生卡頓
        let lastHeartbeat = performance.now();
        let lastStallTimestamp = 0;

        function heartbeatLoop(now) {
            if (!document.hidden && (now - lastHeartbeat) > 1500) {
                lastStallTimestamp = Date.now();
            }
            lastHeartbeat = now;
            window.requestAnimationFrame(heartbeatLoop);
        }
        window.requestAnimationFrame(heartbeatLoop);

        // 只有在近 8 秒內曾偵測到異常卡頓時，重整前才暫存當前座標；一般主動重整不保留
        function handlePageLeave() {
            try {
                const recentlyStalled = (Date.now() - lastStallTimestamp) < 8000;
                if (recentlyStalled && window.scrollY > 120) {
                    sessionStorage.setItem(SCROLL_STALL_KEY, String(Math.round(window.scrollY)));
                } else {
                    sessionStorage.removeItem(SCROLL_STALL_KEY);
                }
            } catch (e) {}
        }

        window.addEventListener('pagehide', handlePageLeave);
        window.addEventListener('beforeunload', handlePageLeave);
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
        expandedPosts: new Set(),          // 已展開全部留言的貼文 ID
        hiddenCommentsPosts: new Set(),    // 使用者手動隱藏留言區的貼文 ID
        commentSortByPost: new Map(),      // 每篇貼文獨立留言排序：newest / oldest / likes_desc / likes_asc
        selectedPostCategory: '分享',
        pendingPostImages: [],             // [{ blob, previewUrl, originalKB, webpKB }]
        lightboxImages: [],
        lightboxIndex: 0
    };

    // 排序設定表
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
    const postsContainer = document.getElementById('forumPostsContainer');
    const forumResultInfo = document.getElementById('forumResultInfo');
    const categoryPills = document.querySelectorAll('#forumCategoryPills .cat-pill');
    const backToTopBtn = document.getElementById('forumBackToTop');

    // 自訂排序選單 DOM
    const sortDropdown = document.getElementById('forumSortDropdown');
    const sortTrigger = document.getElementById('forumSortTrigger');
    const sortCurrentText = document.getElementById('forumSortCurrentText');
    const sortMenu = document.getElementById('forumSortMenu');
    const sortOptions = document.querySelectorAll('#forumSortMenu .custom-sort-option');

    // 討論區專屬搜尋欄與吸頂控制列 DOM
    const searchInput = document.getElementById('forumSearchInput');
    const searchBtn = document.getElementById('forumSearchBtn');
    const searchClear = document.getElementById('forumSearchClear');
    const searchDropdown = document.getElementById('forumSearchDropdown');
    const forumControlBar = document.querySelector('.forum-control-bar');
    const forumSearchBox = document.querySelector('.forum-search-box');
    let searchKbIndex = -1;

    // 主討論區自訂日期下拉選單 DOM
    const forumDateDropdown = document.getElementById('forumDateDropdown');
    const forumDateTrigger = document.getElementById('forumDateTrigger');
    const forumDateCurrentText = document.getElementById('forumDateCurrentText');
    const forumDateMenu = document.getElementById('forumDateMenu');
    const forumDateOptions = document.querySelectorAll('#forumDateMenu .custom-sort-option');
    const forumCustomDateRow = document.getElementById('forumCustomDateRow');
    const forumDateFrom = document.getElementById('forumDateFrom');
    const forumDateTo = document.getElementById('forumDateTo');
    const forumDateClearBtn = document.getElementById('forumDateClearBtn');

    // 個人足跡 DOM
    const myActivityBtn = document.getElementById('myActivityBtn');
    const myActivityPanel = document.getElementById('myActivityPanel');
    const closeActivityBtn = document.getElementById('closeActivityBtn');
    const activityTabs = document.querySelectorAll('#activityTabs .act-tab');
    const activityContentList = document.getElementById('activityContentList');
    const activitySearchInput = document.getElementById('activitySearchInput');
    const activitySearchClear = document.getElementById('activitySearchClear');
    const activitySortDropdown = document.getElementById('activitySortDropdown');
    const activitySortTrigger = document.getElementById('activitySortTrigger');
    const activitySortCurrentText = document.getElementById('activitySortCurrentText');
    const activitySortMenu = document.getElementById('activitySortMenu');
    const activitySortOptions = document.querySelectorAll('#activitySortMenu .custom-sort-option');
    const activityDateDropdown = document.getElementById('activityDateDropdown');
    const activityDateTrigger = document.getElementById('activityDateTrigger');
    const activityDateCurrentText = document.getElementById('activityDateCurrentText');
    const activityDateMenu = document.getElementById('activityDateMenu');
    const activityDateOptions = document.querySelectorAll('#activityDateMenu .custom-sort-option');
    const activityCustomDateRow = document.getElementById('activityCustomDateRow');
    const activityDateFrom = document.getElementById('activityDateFrom');
    const activityDateTo = document.getElementById('activityDateTo');
    const activityFilterSummary = document.getElementById('activityFilterSummary');
    const activityResetFilterBtn = document.getElementById('activityResetFilterBtn');

    // 發文彈窗 DOM
    const openNewPostBtn = document.getElementById('openNewPostBtn');
    const newPostModal = document.getElementById('newPostModal');
    const closeNewPostModal = document.getElementById('closeNewPostModal');
    const newPostForm = document.getElementById('newPostForm');
    const postCatBtns = document.querySelectorAll('#postCategorySelector .select-cat-btn');
    const postTitleInput = document.getElementById('postTitleInput');
    const postContentInput = document.getElementById('postContentInput');
    const postVideoInput = document.getElementById('postVideoInput');
    const postAnonymousCheck = document.getElementById('postAnonymousCheck');
    const postImageInput = document.getElementById('postImageInput');
    const triggerPostImageBtn = document.getElementById('triggerPostImageBtn');
    const postImagePreviewWrap = document.getElementById('postImagePreviewWrap');
    const postImagePreviewGrid = document.getElementById('postImagePreviewGrid');
    const postImageMetaText = document.getElementById('postImageMetaText');
    const removePostImageBtn = document.getElementById('removePostImageBtn');
    const submitNewPostBtn = document.getElementById('submitNewPostBtn');

    // 多圖燈箱 DOM
    const imageLightbox = document.getElementById('imageLightbox');
    const lightboxImg = document.getElementById('lightboxImg');
    const lightboxClose = document.getElementById('lightboxClose');
    const lightboxPrev = document.getElementById('lightboxPrev');
    const lightboxNext = document.getElementById('lightboxNext');
    const lightboxCounter = document.getElementById('lightboxCounter');

    // =========================================================
    // 1. 工具函式：XSS 防護、多圖解析、觸控偵測、連結縮圖預覽快取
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

    function formatCommentContentHtml(rawContent) {
        const str = String(rawContent || '');
        const match = str.match(/^(@[^\s@]{1,30})(\s[\s\S]*)$/);
        if (match) {
            return `<span class="reply-mention-tag">${escapeHtml(match[1])}</span>${escapeHtml(match[2])}`;
        }
        return escapeHtml(str);
    }

    function formatDateTime(isoStr) {
        if (!isoStr) return '';
        const d = new Date(isoStr);
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        const hh = String(d.getHours()).padStart(2, '0');
        const mm = String(d.getMinutes()).padStart(2, '0');
        return `${y}/${m}/${day} ${hh}:${mm}`;
    }

    function isSafeHttpUrl(url) {
        try {
            const parsed = new URL(url);
            return parsed.protocol === 'https:' || parsed.protocol === 'http:';
        } catch {
            return false;
        }
    }

    // 相容單張 URL 與多張 JSON 陣列的圖片欄位解析
    function parseImageUrls(rawVal) {
        if (!rawVal) return [];
        const str = String(rawVal).trim();
        if (!str) return [];
        if (str.charCodeAt(0) === 91) {
            try {
                const arr = JSON.parse(str);
                if (Array.isArray(arr)) {
                    return arr.filter(u => typeof u === 'string' && isSafeHttpUrl(u));
                }
            } catch {
                return [];
            }
        }
        return isSafeHttpUrl(str) ? [str] : [];
    }

    function serializeImageUrls(urls) {
        const valid = (urls || []).filter(u => typeof u === 'string' && isSafeHttpUrl(u));
        if (valid.length === 0) return null;
        if (valid.length === 1) return valid[0];
        return JSON.stringify(valid);
    }

    function getUrlHostname(url) {
        try {
            return new URL(url).hostname.replace(/^www\./, '');
        } catch {
            return '外部連結';
        }
    }

    // 渲染多圖網格（貼文或留言共用，最多 20 張；點擊進入多圖燈箱左右滑動）
    function renderImageGalleryHtml(urls, isComment = false) {
        if (!urls || urls.length === 0) return '';
        const total = urls.length;
        const maxVisible = isComment ? 3 : 4;
        const shown = urls.slice(0, maxVisible);
        const remaining = total - maxVisible;
        const countClass = total === 1
            ? 'gallery-1'
            : (total === 2 ? 'gallery-2' : (total === 3 ? 'gallery-3' : (total === 4 ? 'gallery-4' : 'gallery-many')));
        const wrapClass = isComment ? `comment-media-gallery ${countClass}` : `post-media-gallery ${countClass}`;
        const encodedAll = escapeHtml(JSON.stringify(urls));

        return `
            <div class="${wrapClass}" data-gallery="${encodedAll}">
                ${shown.map((url, idx) => `
                    <div class="gallery-tile zoomable-tile" data-index="${idx}">
                        <img src="${escapeHtml(url)}" alt="附圖 ${idx + 1}" loading="lazy">
                        ${remaining > 0 && idx === maxVisible - 1 ? `<div class="gallery-more-overlay">+${remaining}</div>` : ''}
                    </div>
                `).join('')}
            </div>`;
    }

    // 外部連結／影片縮略圖預覽卡（與圖片並存時使用 compact 模式避免視覺占比過大）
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
        try {
            sessionStorage.setItem('lp_cache_' + url, JSON.stringify(meta));
        } catch (e) {}
    }

    function renderVideoBlock(rawUrl, isCompact = false) {
        if (!rawUrl || !isSafeHttpUrl(rawUrl)) return '';
        const url = rawUrl.trim();
        const compactClass = isCompact ? ' is-compact' : '';

        // 1. YouTube / Shorts：先呈現精巧縮圖播放卡，點擊後才載入受控尺寸播放器
        const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
        if (ytMatch && ytMatch[1]) {
            const vid = ytMatch[1];
            const thumb = `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
            const embedUrl = `https://www.youtube.com/embed/${vid}?autoplay=1`;
            const cached = getCachedPreview(url);
            const titleText = (cached && cached.title) ? cached.title : 'YouTube 影片（點擊直接播放）';
            return `
                <div class="media-link-card is-youtube${compactClass}" data-embed-url="${escapeHtml(embedUrl)}" data-preview-url="${escapeHtml(url)}" data-preview-kind="youtube" role="button" tabindex="0" title="點擊展開播放器">
                    <div class="media-link-thumb">
                        <img src="${thumb}" alt="YouTube 縮圖" loading="lazy">
                        <span class="media-play-badge"><i class="fas fa-play"></i></span>
                    </div>
                    <div class="media-link-info">
                        <span class="media-link-provider"><i class="fab fa-youtube"></i> YouTube</span>
                        <span class="media-link-title">${escapeHtml(titleText)}</span>
                        <span class="media-link-sub">點擊卡片展開影片播放器</span>
                    </div>
                </div>`;
        }

        // 2. Google Drive：呈現精巧縮圖卡，點擊展開受控尺寸預覽器
        const gdMatch = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
        if (gdMatch && gdMatch[1]) {
            const fid = gdMatch[1];
            const thumb = `https://drive.google.com/thumbnail?id=${fid}&sz=w480`;
            const embedUrl = `https://drive.google.com/file/d/${fid}/preview`;
            return `
                <div class="media-link-card is-drive${compactClass}" data-embed-url="${escapeHtml(embedUrl)}" role="button" tabindex="0" title="點擊展開雲端影片">
                    <div class="media-link-thumb">
                        <img src="${thumb}" alt="Google Drive 影片縮圖" loading="lazy" onerror="this.style.display='none'">
                        <span class="media-play-badge"><i class="fas fa-play"></i></span>
                    </div>
                    <div class="media-link-info">
                        <span class="media-link-provider"><i class="fab fa-google-drive"></i> Google 雲端影片</span>
                        <span class="media-link-title">點擊直接展開預覽播放</span>
                        <span class="media-link-sub">drive.google.com</span>
                    </div>
                </div>`;
        }

        // 3. Vimeo：先以快取縮圖呈現，無快取則非同步抓取縮圖
        const vimeoMatch = url.match(/vimeo\.com\/(\d+)/);
        if (vimeoMatch && vimeoMatch[1]) {
            const vid = vimeoMatch[1];
            const embedUrl = `https://player.vimeo.com/video/${vid}?autoplay=1`;
            const cached = getCachedPreview(url);
            const thumbHtml = (cached && cached.image && isSafeHttpUrl(cached.image))
                ? `<img src="${escapeHtml(cached.image)}" alt="Vimeo 縮圖" loading="lazy">`
                : '';
            const titleText = (cached && cached.title) ? cached.title : 'Vimeo 影片（點擊直接播放）';
            return `
                <div class="media-link-card is-vimeo${compactClass}" data-embed-url="${escapeHtml(embedUrl)}" data-preview-url="${escapeHtml(url)}" data-preview-kind="external" role="button" tabindex="0" title="點擊展開播放器">
                    <div class="media-link-thumb">
                        ${thumbHtml}
                        <span class="media-play-badge"><i class="fas fa-play"></i></span>
                    </div>
                    <div class="media-link-info">
                        <span class="media-link-provider"><i class="fab fa-vimeo-v"></i> Vimeo</span>
                        <span class="media-link-title">${escapeHtml(titleText)}</span>
                        <span class="media-link-sub">vimeo.com</span>
                    </div>
                </div>`;
        }

        // 4. 其他外部連結（TikTok / IG / FB / 新聞 / 部落格等）：先查快取，有縮圖顯示預覽卡，否則先顯示備援樣式並背景抓取縮圖
        const cached = getCachedPreview(url);
        const host = getUrlHostname(url);
        if (cached && cached.image && isSafeHttpUrl(cached.image)) {
            return `
                <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="media-link-card is-external${compactClass}">
                    <div class="media-link-thumb">
                        <img src="${escapeHtml(cached.image)}" alt="連結縮圖" loading="lazy" onerror="this.closest('.media-link-thumb').style.display='none'">
                    </div>
                    <div class="media-link-info">
                        <span class="media-link-provider"><i class="fas fa-external-link-alt"></i> ${escapeHtml(cached.publisher || host)}</span>
                        <span class="media-link-title">${escapeHtml(cached.title || url)}</span>
                        <span class="media-link-sub">${escapeHtml(host)}</span>
                    </div>
                </a>`;
        }

        // 尚未抓到或確認無縮圖：保留原本外部連結樣式，並標記 data-preview-url 讓背景嘗試抓取縮圖
        const needsFetch = !cached;
        return `
            <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="video-external-card${compactClass}" ${needsFetch ? `data-preview-url="${escapeHtml(url)}" data-preview-kind="external"` : ''}>
                <i class="fas fa-play-circle" style="font-size: 20px; flex-shrink: 0;"></i>
                <span>點此開啟分享的外部連結 <i class="fas fa-external-link-alt"></i> (${escapeHtml(host)})</span>
            </a>`;
    }

    // 背景非同步抓取外部連結縮圖與標題（支援快取，找不到縮圖時保留原樣式）
    async function hydrateExternalLinkPreviews() {
        const nodes = postsContainer.querySelectorAll('[data-preview-url]');
        const urlsToFetch = new Map();

        nodes.forEach(node => {
            const url = node.dataset.previewUrl;
            const kind = node.dataset.previewKind || 'external';
            if (!url || getCachedPreview(url) || linkPreviewInFlight.has(url)) return;
            urlsToFetch.set(url, kind);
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
                    return {
                        image: json.thumbnail_url || null,
                        title: json.title || null,
                        publisher: json.provider_name || getUrlHostname(url)
                    };
                }
            }
        } catch (e) {}

        if (kind === 'youtube') {
            return { image: null, title: null, publisher: 'YouTube' };
        }

        try {
            const res = await fetch(`https://api.microlink.io/?url=${encodeURIComponent(url)}&audio=false&video=false`);
            if (res.ok) {
                const json = await res.json();
                const d = json && json.data;
                if (d) {
                    const imgUrl = (d.image && d.image.url) || (d.logo && d.logo.url) || null;
                    return {
                        image: imgUrl && isSafeHttpUrl(imgUrl) ? imgUrl : null,
                        title: d.title || null,
                        publisher: d.publisher || getUrlHostname(url)
                    };
                }
            }
        } catch (e) {}

        return { image: null, title: null, publisher: getUrlHostname(url) };
    }

    function applyPreviewToDom(url, meta) {
        if (!meta) return;
        const matchingNodes = Array.from(postsContainer.querySelectorAll('[data-preview-url]'))
            .filter(el => el.dataset.previewUrl === url);

        matchingNodes.forEach(el => {
            el.removeAttribute('data-preview-url');
            if (el.classList.contains('media-link-card')) {
                if (meta.title) {
                    const titleEl = el.querySelector('.media-link-title');
                    if (titleEl) titleEl.textContent = meta.title;
                }
                if (meta.image && isSafeHttpUrl(meta.image)) {
                    const thumbBox = el.querySelector('.media-link-thumb');
                    if (thumbBox && !thumbBox.querySelector('img')) {
                        const img = document.createElement('img');
                        img.src = meta.image;
                        img.alt = '連結縮圖';
                        img.loading = 'lazy';
                        thumbBox.insertBefore(img, thumbBox.firstChild);
                    }
                }
            } else if (el.classList.contains('video-external-card') && meta.image && isSafeHttpUrl(meta.image)) {
                const isCompact = el.classList.contains('is-compact');
                const host = getUrlHostname(url);
                const card = document.createElement('a');
                card.href = url;
                card.target = '_blank';
                card.rel = 'noopener noreferrer';
                card.className = `media-link-card is-external${isCompact ? ' is-compact' : ''}`;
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
    // 2. 前端圖片轉 WebP 壓縮與多圖上傳引擎
    // =========================================================
    async function convertImageToWebP(file, maxDimension = 1280, quality = 0.8) {
        return new Promise((resolve, reject) => {
            if (!file.type.startsWith('image/')) {
                return reject(new Error('請選擇有效的圖片檔案'));
            }
            const reader = new FileReader();
            reader.onerror = () => reject(new Error('讀取圖片失敗'));
            reader.onload = (e) => {
                const img = new Image();
                img.onerror = () => reject(new Error('解析圖片失敗'));
                img.onload = () => {
                    let { width, height } = img;
                    if (width > maxDimension || height > maxDimension) {
                        if (width >= height) {
                            height = Math.round((height * maxDimension) / width);
                            width = maxDimension;
                        } else {
                            width = Math.round((width * maxDimension) / height);
                            height = maxDimension;
                        }
                    }

                    const canvas = document.createElement('canvas');
                    canvas.width = width;
                    canvas.height = height;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, 0, 0, width, height);

                    canvas.toBlob((blob) => {
                        if (!blob) return reject(new Error('WebP 轉換失敗'));
                        resolve({
                            blob,
                            originalKB: Math.round(file.size / 1024),
                            webpKB: Math.round(blob.size / 1024)
                        });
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
        const { error } = await db.storage
            .from('forum-images')
            .upload(fileName, webpBlob, {
                contentType: 'image/webp',
                cacheControl: '31536000',
                upsert: false
            });
        if (error) throw error;

        const { data } = db.storage.from('forum-images').getPublicUrl(fileName);
        return data.publicUrl;
    }

    // 支援刪除單張或多張 JSON 陣列圖片
    async function removeImageFromStorage(rawImageVal) {
        const urls = parseImageUrls(rawImageVal);
        if (urls.length === 0) return;
        const marker = '/storage/v1/object/public/forum-images/';
        const paths = urls
            .map(u => {
                const idx = u.indexOf(marker);
                return idx === -1 ? null : decodeURIComponent(u.slice(idx + marker.length));
            })
            .filter(Boolean);
        if (paths.length > 0) {
            await db.storage.from('forum-images').remove(paths).catch(() => {});
        }
    }

    // =========================================================
    // 3. 登入狀態與資料載入
    // =========================================================
    function requireLoginPrompt() {
        alert('請先登入會員，即可發佈貼文、留言、按愛心與珍藏喔！');
        const loginBtn = document.getElementById('loginBtn');
        if (loginBtn) loginBtn.click();
    }

    async function loadUserContext(session) {
        if (session && session.user) {
            state.user = session.user;
            const { data: prof } = await db
                .from('profiles')
                .select('nickname, has_pet')
                .eq('id', state.user.id)
                .single();
            if (prof) {
                state.profile = {
                    nickname: prof.nickname || '毛孩好朋友',
                    has_pet: prof.has_pet !== undefined ? prof.has_pet : true
                };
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
            if (!state.commentsByPost.has(c.post_id)) {
                state.commentsByPost.set(c.post_id, []);
            }
            state.commentsByPost.get(c.post_id).push(c);
        });

        renderFeed();
        if (myActivityPanel.style.display === 'block') renderMyActivity();
        handleUrlQueryJump();

        // 若是異常卡頓重整，於資料渲染完成後恢復原本閱讀位置
        if (pendingStallScrollY !== null) {
            const targetY = pendingStallScrollY;
            pendingStallScrollY = null;
            requestAnimationFrame(() => window.scrollTo(0, targetY));
        }
    }

    // =========================================================
    // 4. 篩選、6 種高低排序與貼文／留言樹狀列表渲染
    // =========================================================
    let filterToggleBtn = null;

    function updateFilterToggleIndicator() {
        if (!filterToggleBtn) return;
        const hasActive = (state.category !== 'all') || (state.datePreset !== 'all') || (state.sortBy !== 'newest');
        filterToggleBtn.classList.toggle('has-filter', hasActive);
    }

    function setSortMode(mode) {
        if (!SORT_META[mode]) return;
        state.sortBy = mode;
        const meta = SORT_META[mode];
        if (sortCurrentText) {
            sortCurrentText.innerHTML = `<i class="${meta.icon}"></i> ${meta.label}`;
        }
        sortOptions.forEach(opt => {
            opt.classList.toggle('active', opt.dataset.sort === mode);
        });
        updateFilterToggleIndicator();
        renderFeed();
    }

    function setForumDatePreset(preset, shouldRender = true) {
        if (!DATE_META[preset]) return;
        state.datePreset = preset;
        const meta = DATE_META[preset];
        if (forumDateCurrentText) {
            forumDateCurrentText.innerHTML = `<i class="${meta.icon}"></i> ${meta.label}`;
        }
        forumDateOptions.forEach(opt => {
            opt.classList.toggle('active', opt.dataset.date === preset);
        });
        if (forumCustomDateRow) {
            forumCustomDateRow.style.display = preset === 'custom' ? 'flex' : 'none';
        }
        updateFilterToggleIndicator();
        if (shouldRender) renderFeed();
    }

    function setActivitySortMode(mode, shouldRender = true) {
        if (!SORT_META[mode]) return;
        state.activitySort = mode;
        const meta = SORT_META[mode];
        if (activitySortCurrentText) {
            activitySortCurrentText.innerHTML = `<i class="${meta.icon}"></i> ${meta.label}`;
        }
        activitySortOptions.forEach(opt => {
            opt.classList.toggle('active', opt.dataset.sort === mode);
        });
        if (shouldRender) renderMyActivity();
    }

    function setActivityDatePreset(preset, shouldRender = true) {
        if (!DATE_META[preset]) return;
        state.activityDatePreset = preset;
        const meta = DATE_META[preset];
        if (activityDateCurrentText) {
            activityDateCurrentText.innerHTML = `<i class="${meta.icon}"></i> ${meta.label}`;
        }
        activityDateOptions.forEach(opt => {
            opt.classList.toggle('active', opt.dataset.date === preset);
        });
        if (activityCustomDateRow) {
            activityCustomDateRow.style.display = preset === 'custom' ? 'flex' : 'none';
        }
        if (shouldRender) renderMyActivity();
    }

    function matchesDateFilter(isoStr, preset, fromStr, toStr) {
        if (!preset || preset === 'all') return true;
        if (!isoStr) return false;
        const itemDate = new Date(isoStr);
        const now = new Date();

        if (preset === 'today') {
            const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
            return itemDate >= startOfToday;
        }
        if (preset === '7d') {
            return (now.getTime() - itemDate.getTime()) <= 7 * 24 * 60 * 60 * 1000;
        }
        if (preset === '30d') {
            return (now.getTime() - itemDate.getTime()) <= 30 * 24 * 60 * 60 * 1000;
        }
        if (preset === 'custom') {
            if (fromStr) {
                const fromDate = new Date(fromStr + 'T00:00:00');
                if (itemDate < fromDate) return false;
            }
            if (toStr) {
                const toDate = new Date(toStr + 'T23:59:59.999');
                if (itemDate > toDate) return false;
            }
            return true;
        }
        return true;
    }

    function getFilteredSortedPosts() {
        let list = [...state.posts];

        if (state.category !== 'all') {
            list = list.filter(p => !p.is_deleted && p.category === state.category);
        }

        if (state.datePreset !== 'all') {
            list = list.filter(p => matchesDateFilter(p.created_at, state.datePreset, state.dateFrom, state.dateTo));
        }

        switch (state.sortBy) {
            case 'oldest':
                list.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
                break;
            case 'likes_desc':
                list.sort((a, b) => (b.likes_count - a.likes_count) || (new Date(b.created_at) - new Date(a.created_at)));
                break;
            case 'likes_asc':
                list.sort((a, b) => (a.likes_count - b.likes_count) || (new Date(b.created_at) - new Date(a.created_at)));
                break;
            case 'comments_desc':
                list.sort((a, b) => (b.comments_count - a.comments_count) || (new Date(b.created_at) - new Date(a.created_at)));
                break;
            case 'comments_asc':
                list.sort((a, b) => (a.comments_count - b.comments_count) || (new Date(b.created_at) - new Date(a.created_at)));
                break;
            case 'newest':
            default:
                list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
                break;
        }

        return list;
    }

    function renderFeed() {
        const list = getFilteredSortedPosts();
        forumResultInfo.textContent = `共 ${list.length} 則討論話題`;

        if (list.length === 0) {
            postsContainer.innerHTML = `
                <div class="forum-empty">
                    <i class="fas fa-paw"></i> 目前這個分類還沒有貼文，成為第一個分享毛孩故事的家長吧！
                </div>`;
            return;
        }

        postsContainer.innerHTML = list.map(post => renderPostCardHtml(post)).join('');
        hydrateExternalLinkPreviews();
    }

    function renderPostCardHtml(post) {
        const comments = state.commentsByPost.get(post.id) || [];
        const isExpanded = state.expandedPosts.has(post.id);
        const isOwner = state.user && state.user.id === post.user_id;
        const isLiked = state.userLikes.has(`post:${post.id}`);
        const isBookmarked = state.userBookmarks.has(`post:${post.id}`);
        const isAnonymous = Boolean(post.is_anonymous);
        const displayAuthorName = isAnonymous ? '匿名毛孩家長' : post.author_nickname;
        const badgeIcon = isAnonymous
            ? '<i class="fas fa-user-secret" title="完全匿名發佈"></i>'
            : (post.author_has_pet
                ? '<i class="fas fa-paw" title="毛孩家長"></i>'
                : '<i class="fas fa-seedling" title="準備養狗"></i>');
        const catIconClass = CATEGORY_ICON[post.category] || 'fas fa-tag';
        const postImages = parseImageUrls(post.image_url);
        const hasBothMedia = postImages.length > 0 && Boolean(post.video_url);

        if (post.is_deleted) {
            return `
                <article class="post-card is-soft-deleted" id="post-${post.id}" data-post-id="${post.id}">
                    <div class="deleted-placeholder">
                        <i class="fas fa-ban"></i>
                        <span>此貼文已刪除</span>
                    </div>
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

        // 有留言時預設直接顯示前 2 串（無須每次先點開）；點擊留言鈕可直接展開並聚焦底部輸入框
        const shouldShowCommentsArea = comments.length > 0 || isExpanded;

        return `
            <article class="post-card" id="post-${post.id}" data-post-id="${post.id}">
                <div class="post-card-header">
                    <div class="post-author-meta">
                        <span class="cat-badge cat-${escapeHtml(post.category)}"><i class="${catIconClass}"></i> ${escapeHtml(post.category)}</span>
                        <span class="author-name">${badgeIcon} ${escapeHtml(displayAuthorName)}</span>
                        <span class="post-time">${formatDateTime(post.created_at)}</span>
                    </div>
                    ${isOwner ? `<button type="button" class="delete-btn delete-post-btn" data-post-id="${post.id}"><i class="far fa-trash-alt"></i> 刪除</button>` : ''}
                </div>

                <h3 class="post-title">${escapeHtml(post.title)}</h3>
                <div class="post-body-text">${escapeHtml(post.content)}</div>

                ${renderImageGalleryHtml(postImages, false)}

                ${post.video_url ? renderVideoBlock(post.video_url, hasBothMedia) : ''}

                <div class="post-actions-bar">
                    <button type="button" class="action-chip-btn like-btn ${isLiked ? 'liked' : ''}" data-type="post" data-id="${post.id}">
                        <i class="${isLiked ? 'fas' : 'far'} fa-heart"></i>
                        <span>${post.likes_count}</span>
                    </button>
                    <button type="button" class="action-chip-btn toggle-comments-btn" data-post-id="${post.id}">
                        <i class="far fa-comment-dots"></i>
                        <span>留言 (${post.comments_count})</span>
                    </button>
                    <button type="button" class="action-chip-btn bookmark-btn ${isBookmarked ? 'bookmarked' : ''}" data-type="post" data-id="${post.id}">
                        <i class="${isBookmarked ? 'fas' : 'far'} fa-bookmark"></i>
                        <span>${isBookmarked ? '已珍藏' : '珍藏'}</span>
                    </button>
                </div>

                <div class="comments-wrapper" id="comments-wrap-${post.id}" style="display: ${shouldShowCommentsArea ? 'block' : 'none'};">
                    ${renderCommentsSectionHtml(post.id, comments, false, isExpanded)}
                </div>
            </article>`;
    }

    function sortTopComments(list, sortMode) {
        const arr = [...list];
        switch (sortMode) {
            case 'oldest':
                arr.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
                break;
            case 'likes_desc':
                arr.sort((a, b) => (b.likes_count - a.likes_count) || (new Date(b.created_at) - new Date(a.created_at)));
                break;
            case 'likes_asc':
                arr.sort((a, b) => (a.likes_count - b.likes_count) || (new Date(b.created_at) - new Date(a.created_at)));
                break;
            case 'newest':
            default:
                arr.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
                break;
        }
        return arr;
    }

    function renderCommentsSectionHtml(postId, comments, isPostDeleted, isFullExpanded) {
        const isHidden = state.hiddenCommentsPosts.has(postId);
        const rawTopComments = comments.filter(c => !c.parent_id);
        const repliesMap = new Map();
        comments.filter(c => c.parent_id).forEach(r => {
            if (!repliesMap.has(r.parent_id)) repliesMap.set(r.parent_id, []);
            repliesMap.get(r.parent_id).push(r);
        });

        const currentSort = state.commentSortByPost.get(postId) || 'newest';
        const sortedTopComments = sortTopComments(rawTopComments, currentSort);

        // 1. 留言區頂部列（討論留言數 ＋ 隱藏／顯示切換鈕 ＋ 留言排序）
        const headerBarHtml = rawTopComments.length > 0 ? `
            <div class="comments-header-bar${isHidden ? ' is-hidden-state' : ''}">
                <div class="comments-header-left">
                    <span class="comments-section-title">
                        <i class="fas fa-comments ic-green"></i> 討論留言（${comments.length} 則）
                    </span>
                    <button type="button" class="comments-visibility-btn" data-post-id="${postId}">
                        <i class="fas ${isHidden ? 'fa-eye' : 'fa-eye-slash'}"></i> ${isHidden ? '顯示留言' : '隱藏留言'}
                    </button>
                </div>
                ${isHidden ? '' : `
                <div class="comment-sort-pills" data-post-id="${postId}">
                    <button type="button" class="comment-sort-pill ${currentSort === 'newest' ? 'active' : ''}" data-csort="newest">
                        <i class="fas fa-clock"></i> 最新
                    </button>
                    <button type="button" class="comment-sort-pill ${currentSort === 'oldest' ? 'active' : ''}" data-csort="oldest">
                        <i class="fas fa-history"></i> 最舊
                    </button>
                    <button type="button" class="comment-sort-pill ${currentSort === 'likes_desc' ? 'active' : ''}" data-csort="likes_desc">
                        <i class="fas fa-heart"></i> 愛心最多
                    </button>
                    <button type="button" class="comment-sort-pill ${currentSort === 'likes_asc' ? 'active' : ''}" data-csort="likes_asc">
                        <i class="far fa-heart"></i> 愛心最少
                    </button>
                </div>`}
            </div>` : '';

        // 若使用者選擇隱藏留言，僅保留精簡標題列與「顯示留言」按鈕
        if (isHidden && rawTopComments.length > 0) {
            return headerBarHtml;
        }

        // 計算預覽與展開數量：預設顯示第 1 串主留言（含其下最多 1 則回覆），超出即顯示展開按鈕
        const collapsedTop = sortedTopComments.slice(0, PREVIEW_THREADS_LIMIT);
        const collapsedTotalCount = collapsedTop.reduce((sum, c) => {
            const rLen = (repliesMap.get(c.id) || []).length;
            return sum + 1 + Math.min(rLen, PREVIEW_REPLIES_LIMIT);
        }, 0);

        const visibleTopComments = isFullExpanded ? sortedTopComments : collapsedTop;
        let visibleCommentsCount = 0;

        // 2. 他人留言與 3px 枝狀回覆串優先顯示在上方
        const threadsHtml = visibleTopComments.length > 0
            ? `<div class="comments-list-body">
                ${visibleTopComments.map(c => {
                    const allReplies = repliesMap.get(c.id) || [];
                    const shownReplies = isFullExpanded ? allReplies : allReplies.slice(0, PREVIEW_REPLIES_LIMIT);
                    visibleCommentsCount += 1 + shownReplies.length;
                    const branchHtml = shownReplies.length > 0
                        ? `<div class="comment-replies-branch">
                               ${shownReplies.map(r => renderSingleCommentHtml(r, true, isPostDeleted)).join('')}
                           </div>`
                        : '';
                    return `
                        <div class="comment-thread" data-thread-id="${c.id}">
                            ${renderSingleCommentHtml(c, false, isPostDeleted)}
                            ${branchHtml}
                        </div>`;
                }).join('')}
               </div>`
            : `<div style="font-size:13.5px; color:#94a3b8; text-align:center; padding:6px 0 10px;">目前還沒有留言，成為第一個回應的家長吧！</div>`;

        // 3. 超過預覽門檻即顯示「展開其餘 X 則留言」，展開後提供「收合部分留言」
        const hiddenCommentsCount = Math.max(0, comments.length - visibleCommentsCount);
        const canCollapse = isFullExpanded && comments.length > collapsedTotalCount;
        const expandMoreHtml = hiddenCommentsCount > 0
            ? `<button type="button" class="expand-more-comments-btn" data-post-id="${postId}" data-action="expand">
                    <i class="fas fa-chevron-down"></i> 展開其餘 ${hiddenCommentsCount} 則留言（共 ${comments.length} 則）
               </button>`
            : (canCollapse
                ? `<button type="button" class="expand-more-comments-btn" data-post-id="${postId}" data-action="collapse">
                        <i class="fas fa-chevron-up"></i> 收合部分留言
                   </button>`
                : '');

        // 4. 撰寫留言表單移至留言列表最下方，預設單行收合不擋住他人留言
        const commentHint = isTouchOrMobileDevice()
            ? '寫下友善留言...'
            : '寫下友善留言...（Enter 送出 / Shift + Enter 換行）';

        const composerCollapsedClass = rawTopComments.length > 0 ? ' is-collapsed' : '';
        const formHtml = isPostDeleted ? '' : `
            <div class="comment-composer-area">
                <form class="comment-form${composerCollapsedClass}" data-post-id="${postId}" data-parent-id="">
                    <div class="comment-input-row">
                        <textarea class="comment-textarea" placeholder="${commentHint}" maxlength="1000" required></textarea>
                        <button type="button" class="comment-quick-expand-btn"><i class="fas fa-pen"></i> 留言</button>
                    </div>
                    <div class="comment-multi-preview" style="display: none;"></div>
                    <div class="comment-video-input-row" style="display: none;">
                        <input type="url" class="comment-video-input" placeholder="貼上 YouTube / 影片或外部參考連結（選填）...">
                    </div>
                    <div class="comment-toolbar">
                        <div class="comment-media-controls">
                            <label class="comment-img-btn">
                                <i class="fas fa-images"></i> 附加圖片 (最多20張)
                                <input type="file" class="comment-img-input" accept="image/*" multiple hidden>
                            </label>
                            <button type="button" class="comment-video-toggle-btn">
                                <i class="fas fa-link"></i> 附加影片/連結
                            </button>
                            <span class="comment-img-status" style="font-size:12px; color:#047857;"></span>
                        </div>
                        <button type="submit" class="comment-submit-btn">送出留言</button>
                    </div>
                    <div class="comment-guideline-hint">
                        <i class="fas fa-heart"></i> 友善原則：不人身攻擊、不惡意引戰；留言採會員暱稱顯示。
                    </div>
                </form>
            </div>`;

        return headerBarHtml + threadsHtml + expandMoreHtml + formHtml;
    }

        const currentSort = state.commentSortByPost.get(postId) || 'newest';
        const sortedTopComments = sortTopComments(rawTopComments, currentSort);
        const visibleTopComments = isFullExpanded
            ? sortedTopComments
            : sortedTopComments.slice(0, PREVIEW_THREADS_LIMIT);
        const hiddenCount = sortedTopComments.length - visibleTopComments.length;

        // 1. 留言區頂部列（含留言排序：時間新舊、愛心多寡）
        const headerBarHtml = rawTopComments.length > 0 ? `
            <div class="comments-header-bar">
                <span class="comments-section-title">
                    <i class="fas fa-comments ic-green"></i> 討論留言（${comments.length} 則）
                </span>
                <div class="comment-sort-pills" data-post-id="${postId}">
                    <button type="button" class="comment-sort-pill ${currentSort === 'newest' ? 'active' : ''}" data-csort="newest">
                        <i class="fas fa-clock"></i> 最新
                    </button>
                    <button type="button" class="comment-sort-pill ${currentSort === 'oldest' ? 'active' : ''}" data-csort="oldest">
                        <i class="fas fa-history"></i> 最舊
                    </button>
                    <button type="button" class="comment-sort-pill ${currentSort === 'likes_desc' ? 'active' : ''}" data-csort="likes_desc">
                        <i class="fas fa-heart"></i> 愛心最多
                    </button>
                    <button type="button" class="comment-sort-pill ${currentSort === 'likes_asc' ? 'active' : ''}" data-csort="likes_asc">
                        <i class="far fa-heart"></i> 愛心最少
                    </button>
                </div>
            </div>` : '';

        // 2. 他人留言與枝狀回覆串優先顯示在上方
        const threadsHtml = visibleTopComments.length > 0
            ? `<div class="comments-list-body">
                ${visibleTopComments.map(c => {
                    const replies = repliesMap.get(c.id) || [];
                    const branchHtml = replies.length > 0
                        ? `<div class="comment-replies-branch">
                               ${replies.map(r => renderSingleCommentHtml(r, true, isPostDeleted)).join('')}
                           </div>`
                        : '';
                    return `
                        <div class="comment-thread" data-thread-id="${c.id}">
                            ${renderSingleCommentHtml(c, false, isPostDeleted)}
                            ${branchHtml}
                        </div>`;
                }).join('')}
               </div>`
            : `<div style="font-size:13.5px; color:#94a3b8; text-align:center; padding:6px 0 10px;">目前還沒有留言，成為第一個回應的家長吧！</div>`;

        // 3. 若超過預設預覽串數，顯示展開／收合全部留言鈕
        const expandMoreHtml = hiddenCount > 0
            ? `<button type="button" class="expand-more-comments-btn" data-post-id="${postId}" data-action="expand">
                    <i class="fas fa-chevron-down"></i> 展開其餘 ${hiddenCount} 串留言（共 ${comments.length} 則）
               </button>`
            : (isFullExpanded && sortedTopComments.length > PREVIEW_THREADS_LIMIT
                ? `<button type="button" class="expand-more-comments-btn" data-post-id="${postId}" data-action="collapse">
                        <i class="fas fa-chevron-up"></i> 收合部分留言
                   </button>`
                : '');

        // 4. 撰寫留言表單移至留言列表最下方，且預設精簡單行（點擊才展開工具列），不再擋住他人留言
        const commentHint = isTouchOrMobileDevice()
            ? '寫下友善留言...'
            : '寫下友善留言...（Enter 送出 / Shift + Enter 換行）';

        const composerCollapsedClass = rawTopComments.length > 0 ? ' is-collapsed' : '';
        const formHtml = isPostDeleted ? '' : `
            <div class="comment-composer-area">
                <form class="comment-form${composerCollapsedClass}" data-post-id="${postId}" data-parent-id="">
                    <div class="comment-input-row">
                        <textarea class="comment-textarea" placeholder="${commentHint}" maxlength="1000" required></textarea>
                        <button type="button" class="comment-quick-expand-btn"><i class="fas fa-pen"></i> 留言</button>
                    </div>
                    <div class="comment-multi-preview" style="display: none;"></div>
                    <div class="comment-video-input-row" style="display: none;">
                        <input type="url" class="comment-video-input" placeholder="貼上 YouTube / 影片或外部參考連結（選填）...">
                    </div>
                    <div class="comment-toolbar">
                        <div class="comment-media-controls">
                            <label class="comment-img-btn">
                                <i class="fas fa-images"></i> 附加圖片 (最多20張)
                                <input type="file" class="comment-img-input" accept="image/*" multiple hidden>
                            </label>
                            <button type="button" class="comment-video-toggle-btn">
                                <i class="fas fa-link"></i> 附加影片/連結
                            </button>
                            <span class="comment-img-status" style="font-size:12px; color:#047857;"></span>
                        </div>
                        <button type="submit" class="comment-submit-btn">送出留言</button>
                    </div>
                    <div class="comment-guideline-hint">
                        <i class="fas fa-heart"></i> 友善原則：不人身攻擊、不惡意引戰；留言採會員暱稱顯示。
                    </div>
                </form>
            </div>`;

        return headerBarHtml + threadsHtml + expandMoreHtml + formHtml;
    }

    function renderSingleCommentHtml(c, isReply, isPostDeleted = false) {
        const isOwner = state.user && state.user.id === c.user_id;
        const isLiked = state.userLikes.has(`comment:${c.id}`);
        const isBookmarked = state.userBookmarks.has(`comment:${c.id}`);
        const badgeIcon = c.author_has_pet
            ? '<i class="fas fa-paw" title="毛孩家長"></i>'
            : '<i class="fas fa-seedling" title="準備養狗"></i>';
        const threadParentId = isReply ? (c.parent_id || c.id) : c.id;
        const replyToName = isReply ? c.author_nickname : '';
        const commentImages = parseImageUrls(c.image_url);

        if (c.is_deleted) {
            return `
                <div class="comment-item ${isReply ? 'is-reply' : 'is-parent'} is-soft-deleted" id="comment-${c.id}">
                    <div class="deleted-placeholder" style="padding:2px 0; font-size:13.5px;">
                        <i class="fas fa-ban"></i>
                        <span>此留言已刪除</span>
                    </div>
                </div>`;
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

                ${renderImageGalleryHtml(commentImages, true)}

                ${c.video_url ? `<div class="comment-video-wrap">${renderVideoBlock(c.video_url, true)}</div>` : ''}

                <div class="comment-actions">
                    <button type="button" class="mini-action-btn like-btn ${isLiked ? 'liked' : ''}" data-type="comment" data-id="${c.id}">
                        <i class="${isLiked ? 'fas' : 'far'} fa-heart"></i> ${c.likes_count}
                    </button>
                    <button type="button" class="mini-action-btn bookmark-btn ${isBookmarked ? 'bookmarked' : ''}" data-type="comment" data-id="${c.id}">
                        <i class="${isBookmarked ? 'fas' : 'far'} fa-bookmark"></i> ${isBookmarked ? '已珍藏' : '珍藏'}
                    </button>
                    ${!isPostDeleted ? `<button type="button" class="mini-action-btn reply-toggle-btn" data-comment-id="${c.id}" data-parent-id="${threadParentId}" data-reply-to="${escapeHtml(replyToName)}" data-post-id="${c.post_id}"><i class="fas fa-reply"></i> 回覆</button>` : ''}
                </div>

                <div class="reply-form-container" id="reply-box-${c.id}"></div>
            </div>`;
    }

    // 單一貼文局部刷新留言區（切換留言排序或展開時不重整整頁）
    function refreshPostCommentsArea(postId) {
        const post = state.posts.find(p => String(p.id) === String(postId));
        const wrap = document.getElementById(`comments-wrap-${postId}`);
        if (!post || !wrap) return;
        const comments = state.commentsByPost.get(post.id) || [];
        const isExpanded = state.expandedPosts.has(post.id);
        wrap.style.display = 'block';
        wrap.innerHTML = renderCommentsSectionHtml(post.id, comments, Boolean(post.is_deleted), isExpanded);
        hydrateExternalLinkPreviews();
    }

    // =========================================================
    // 5. 多圖燈箱互動（右上角即時顯示順序＋脈衝提示、左右鍵與手機手勢滑動）
    // =========================================================
    let counterPulseTimer = null;

    function openLightbox(images, startIndex = 0) {
        if (!images || images.length === 0) return;
        state.lightboxImages = images;
        state.lightboxIndex = Math.max(0, Math.min(startIndex, images.length - 1));
        updateLightboxView(false);
        imageLightbox.style.display = 'flex';
    }

    function updateLightboxView(triggerPulse = false) {
        const imgs = state.lightboxImages;
        const idx = state.lightboxIndex;
        if (!imgs || imgs.length === 0) return;
        lightboxImg.style.transition = '';
        lightboxImg.style.transform = '';
        lightboxImg.src = imgs[idx];
        const hasMultiple = imgs.length > 1;
        if (lightboxPrev) lightboxPrev.style.display = hasMultiple ? 'inline-flex' : 'none';
        if (lightboxNext) lightboxNext.style.display = hasMultiple ? 'inline-flex' : 'none';
        if (lightboxCounter) {
            lightboxCounter.style.display = hasMultiple ? 'inline-flex' : 'none';
            lightboxCounter.textContent = `${idx + 1} / ${imgs.length}`;
            if (hasMultiple && triggerPulse) {
                lightboxCounter.classList.remove('is-switching');
                void lightboxCounter.offsetWidth;
                lightboxCounter.classList.add('is-switching');
                clearTimeout(counterPulseTimer);
                counterPulseTimer = setTimeout(() => {
                    lightboxCounter.classList.remove('is-switching');
                }, 420);
            }
        }
    }

    function stepLightbox(delta) {
        if (state.lightboxImages.length <= 1) return;
        const len = state.lightboxImages.length;
        state.lightboxIndex = (state.lightboxIndex + delta + len) % len;
        updateLightboxView(true);
    }

    if (lightboxPrev) lightboxPrev.addEventListener('click', (e) => { e.stopPropagation(); stepLightbox(-1); });
    if (lightboxNext) lightboxNext.addEventListener('click', (e) => { e.stopPropagation(); stepLightbox(1); });

    let lbTouchStartX = 0;
    let lbTouchDeltaX = 0;
    let lbIsSwiping = false;
    if (imageLightbox) {
        imageLightbox.addEventListener('touchstart', (e) => {
            if (e.touches.length === 1 && state.lightboxImages.length > 1) {
                lbTouchStartX = e.touches[0].clientX;
                lbTouchDeltaX = 0;
                lbIsSwiping = true;
                lightboxImg.style.transition = 'none';
            }
        }, { passive: true });

        imageLightbox.addEventListener('touchmove', (e) => {
            if (!lbIsSwiping || e.touches.length !== 1) return;
            lbTouchDeltaX = e.touches[0].clientX - lbTouchStartX;
            const clamped = Math.max(-120, Math.min(120, lbTouchDeltaX * 0.45));
            lightboxImg.style.transform = `translateX(${clamped}px)`;
        }, { passive: true });

        imageLightbox.addEventListener('touchend', () => {
            if (!lbIsSwiping) return;
            lbIsSwiping = false;
            if (Math.abs(lbTouchDeltaX) > 45) {
                stepLightbox(lbTouchDeltaX < 0 ? 1 : -1);
            } else {
                lightboxImg.style.transition = 'transform 0.2s ease';
                lightboxImg.style.transform = '';
            }
            lbTouchDeltaX = 0;
        }, { passive: true });

        imageLightbox.addEventListener('touchcancel', () => {
            lbIsSwiping = false;
            lbTouchDeltaX = 0;
            lightboxImg.style.transition = 'transform 0.2s ease';
            lightboxImg.style.transform = '';
        }, { passive: true });
    }

    // =========================================================
    // 6. 事件委派：留言排序、點擊展開影片、多圖燈箱、按讚、珍藏、回覆、刪除
    // =========================================================
    postsContainer.addEventListener('focusin', (e) => {
        const ta = e.target.closest('.comment-textarea');
        if (ta) {
            const form = ta.closest('.comment-form');
            if (form && form.classList.contains('is-collapsed')) {
                form.classList.remove('is-collapsed');
            }
        }
    });

    postsContainer.addEventListener('click', async (e) => {
        // 1. 點擊收合的「留言」小按鈕，展開撰寫框並聚焦
        const quickExpand = e.target.closest('.comment-quick-expand-btn');
        if (quickExpand) {
            const form = quickExpand.closest('.comment-form');
            if (form) {
                form.classList.remove('is-collapsed');
                const ta = form.querySelector('.comment-textarea');
                if (ta) ta.focus();
            }
            return;
        }

        // 1-b. 切換「隱藏留言 / 顯示留言」
        const visBtn = e.target.closest('.comments-visibility-btn');
        if (visBtn) {
            const postId = visBtn.dataset.postId;
            if (state.hiddenCommentsPosts.has(postId)) {
                state.hiddenCommentsPosts.delete(postId);
            } else {
                state.hiddenCommentsPosts.add(postId);
            }
            refreshPostCommentsArea(postId);
            return;
        }

        // 2. 留言排序切換（時間新舊 / 愛心多寡）
        const cSortBtn = e.target.closest('.comment-sort-pill');
        if (cSortBtn) {
            const bar = cSortBtn.closest('.comment-sort-pills');
            const postId = bar ? bar.dataset.postId : null;
            if (postId) {
                state.commentSortByPost.set(postId, cSortBtn.dataset.csort);
                refreshPostCommentsArea(postId);
            }
            return;
        }

        // 3. 展開／收合其餘留言串
        const expandMoreBtn = e.target.closest('.expand-more-comments-btn');
        if (expandMoreBtn) {
            const postId = expandMoreBtn.dataset.postId;
            if (expandMoreBtn.dataset.action === 'expand') {
                state.expandedPosts.add(postId);
            } else {
                state.expandedPosts.delete(postId);
            }
            refreshPostCommentsArea(postId);
            return;
        }

        // 4. 點擊 YouTube / Drive / Vimeo 縮圖卡，原地載入受控尺寸播放器
        const embedCard = e.target.closest('.media-link-card[data-embed-url]');
        if (embedCard) {
            const embedUrl = embedCard.dataset.embedUrl;
            if (embedUrl && isSafeHttpUrl(embedUrl)) {
                const player = document.createElement('div');
                player.className = 'video-embed-container is-controlled';
                player.innerHTML = `<iframe src="${escapeHtml(embedUrl)}" title="內嵌影片播放器" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`;
                embedCard.replaceWith(player);
            }
            return;
        }

        // 5. 點擊多圖網格任一張開啟多圖燈箱
        const tile = e.target.closest('.zoomable-tile');
        if (tile) {
            const gallery = tile.closest('[data-gallery]');
            if (gallery) {
                try {
                    const imgs = JSON.parse(gallery.dataset.gallery);
                    openLightbox(imgs, parseInt(tile.dataset.index || '0', 10));
                } catch (err) {}
            }
            return;
        }

        // 6. 刪除留言預覽區中的單張待上傳圖片
        const removeCommentImgBtn = e.target.closest('.comment-remove-img-btn');
        if (removeCommentImgBtn) {
            const form = removeCommentImgBtn.closest('.comment-form');
            const idx = parseInt(removeCommentImgBtn.dataset.idx, 10);
            if (form && Array.isArray(form._webpImages) && !Number.isNaN(idx)) {
                const removed = form._webpImages.splice(idx, 1)[0];
                if (removed && removed.previewUrl) URL.revokeObjectURL(removed.previewUrl);
                renderCommentPendingImages(form);
            }
            return;
        }

        // 7. 展開／收起留言影片連結輸入框
        const videoToggleBtn = e.target.closest('.comment-video-toggle-btn');
        if (videoToggleBtn) {
            const form = videoToggleBtn.closest('.comment-form');
            const row = form ? form.querySelector('.comment-video-input-row') : null;
            if (row) {
                const willShow = row.style.display === 'none';
                row.style.display = willShow ? 'block' : 'none';
                videoToggleBtn.classList.toggle('active', willShow);
                if (willShow) {
                    const inp = row.querySelector('.comment-video-input');
                    if (inp) inp.focus();
                }
            }
            return;
        }

        // 8. 貼文下方「留言 (X)」按鈕：開啟留言區並直接聚焦底部的留言輸入框
        const toggleBtn = e.target.closest('.toggle-comments-btn');
        if (toggleBtn) {
            const postId = toggleBtn.dataset.postId;
            state.expandedPosts.add(postId);
            state.hiddenCommentsPosts.delete(postId);
            refreshPostCommentsArea(postId);
            const wrap = document.getElementById(`comments-wrap-${postId}`);
            if (wrap) {
                const composerForm = wrap.querySelector('.comment-composer-area .comment-form');
                if (composerForm) {
                    composerForm.classList.remove('is-collapsed');
                    const ta = composerForm.querySelector('.comment-textarea');
                    if (ta) {
                        ta.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        setTimeout(() => ta.focus(), 200);
                    }
                }
            }
            return;
        }

        // 9. 按讚
        const likeBtn = e.target.closest('.like-btn');
        if (likeBtn) {
            if (!state.user) return requireLoginPrompt();
            const type = likeBtn.dataset.type;
            const id = likeBtn.dataset.id;
            const key = `${type}:${id}`;
            likeBtn.disabled = true;

            if (state.userLikes.has(key)) {
                const { error } = await db.from('forum_likes')
                    .delete()
                    .eq('user_id', state.user.id)
                    .eq('target_type', type)
                    .eq('target_id', id);
                if (!error) state.userLikes.delete(key);
            } else {
                const { error } = await db.from('forum_likes').insert({
                    user_id: state.user.id,
                    target_type: type,
                    target_id: id
                });
                if (!error) state.userLikes.add(key);
            }
            await loadForumData();
            return;
        }

        // 10. 珍藏
        const bmBtn = e.target.closest('.bookmark-btn');
        if (bmBtn) {
            if (!state.user) return requireLoginPrompt();
            const type = bmBtn.dataset.type;
            const id = bmBtn.dataset.id;
            const key = `${type}:${id}`;
            bmBtn.disabled = true;

            if (state.userBookmarks.has(key)) {
                const { error } = await db.from('forum_bookmarks')
                    .delete()
                    .eq('user_id', state.user.id)
                    .eq('target_type', type)
                    .eq('target_id', id);
                if (!error) state.userBookmarks.delete(key);
            } else {
                const { error } = await db.from('forum_bookmarks').insert({
                    user_id: state.user.id,
                    target_type: type,
                    target_id: id
                });
                if (!error) state.userBookmarks.add(key);
            }
            renderFeed();
            if (myActivityPanel.style.display === 'block') renderMyActivity();
            return;
        }

        // 11. 回覆（支援主留言與子回覆持續接續，並自動預填 @對方暱稱）
        const replyToggle = e.target.closest('.reply-toggle-btn');
        if (replyToggle) {
            if (!state.user) return requireLoginPrompt();
            const commentId = replyToggle.dataset.commentId;
            const threadParentId = replyToggle.dataset.parentId || commentId;
            const replyToName = replyToggle.dataset.replyTo || '';
            const postId = replyToggle.dataset.postId;
            const box = document.getElementById(`reply-box-${commentId}`);
            if (!box) return;

            if (box.innerHTML.trim() !== '') {
                box.innerHTML = '';
            } else {
                const replyHint = isTouchOrMobileDevice()
                    ? (replyToName ? `回覆 @${replyToName}...` : '友善回覆此留言...')
                    : (replyToName ? `回覆 @${replyToName}...（Enter 送出 / Shift + Enter 換行）` : '友善回覆此留言...（Enter 送出 / Shift + Enter 換行）');

                box.innerHTML = `
                    <form class="comment-form reply-form-box" data-post-id="${postId}" data-parent-id="${threadParentId}">
                        <div class="comment-input-row">
                            <textarea class="comment-textarea" placeholder="${escapeHtml(replyHint)}" maxlength="1000" required></textarea>
                        </div>
                        <div class="comment-multi-preview" style="display: none;"></div>
                        <div class="comment-video-input-row" style="display: none;">
                            <input type="url" class="comment-video-input" placeholder="貼上 YouTube / 影片或外部參考連結（選填）...">
                        </div>
                        <div class="comment-toolbar">
                            <div class="comment-media-controls">
                                <label class="comment-img-btn">
                                    <i class="fas fa-images"></i> 附圖 (最多20張)
                                    <input type="file" class="comment-img-input" accept="image/*" multiple hidden>
                                </label>
                                <button type="button" class="comment-video-toggle-btn">
                                    <i class="fas fa-link"></i> 影片/連結
                                </button>
                                <span class="comment-img-status" style="font-size:12px; color:#047857;"></span>
                            </div>
                            <button type="submit" class="comment-submit-btn">送出回覆</button>
                        </div>
                    </form>`;
                const ta = box.querySelector('textarea');
                if (ta) {
                    if (replyToName) {
                        ta.value = `@${replyToName} `;
                    }
                    ta.focus();
                    const len = ta.value.length;
                    ta.setSelectionRange(len, len);
                }
            }
            return;
        }

        // 12. 刪除貼文 / 刪除留言
        const delPostBtn = e.target.closest('.delete-post-btn');
        if (delPostBtn) {
            if (!confirm('確定要刪除這篇貼文嗎？')) return;
            const postId = delPostBtn.dataset.postId;
            const { data, error } = await db.rpc('smart_delete_post', { p_post_id: postId });
            if (error) {
                alert('刪除失敗：' + error.message);
            } else {
                if (data && data.old_image_url) {
                    await removeImageFromStorage(data.old_image_url);
                }
                await loadUserInteractions();
                await loadForumData();
            }
            return;
        }

        const delCommentBtn = e.target.closest('.delete-comment-btn');
        if (delCommentBtn) {
            if (!confirm('確定要刪除這則留言嗎？')) return;
            const commentId = delCommentBtn.dataset.commentId;
            const { data, error } = await db.rpc('smart_delete_comment', { p_comment_id: commentId });
            if (error) {
                alert('刪除失敗：' + error.message);
            } else {
                if (data && data.old_image_url) {
                    await removeImageFromStorage(data.old_image_url);
                }
                await loadUserInteractions();
                await loadForumData();
            }
        }
    });

    // 留言區多圖選擇與預覽（最多 20 張，附帶順序編號）
    function renderCommentPendingImages(form) {
        const previewEl = form.querySelector('.comment-multi-preview');
        const statusEl = form.querySelector('.comment-img-status');
        const list = form._webpImages || [];
        if (!previewEl || !statusEl) return;

        if (list.length === 0) {
            previewEl.style.display = 'none';
            previewEl.innerHTML = '';
            statusEl.textContent = '';
            return;
        }

        const totalKB = list.reduce((sum, item) => sum + item.webpKB, 0);
        previewEl.style.display = 'flex';
        previewEl.innerHTML = list.map((item, idx) => `
            <div class="multi-preview-item">
                <img src="${item.previewUrl}" alt="預覽 ${idx + 1}">
                <span class="multi-preview-order">${idx + 1}</span>
                <button type="button" class="multi-preview-remove comment-remove-img-btn" data-idx="${idx}" title="移除此張">×</button>
            </div>
        `).join('');
        statusEl.innerHTML = `<i class="fas fa-check-circle"></i> 已選 ${list.length}/${MAX_UPLOAD_IMAGES} 張 (WebP 共 ${totalKB}KB)`;
    }

    postsContainer.addEventListener('change', async (e) => {
        const imgInput = e.target.closest('.comment-img-input');
        if (!imgInput || !imgInput.files || imgInput.files.length === 0) return;
        const form = imgInput.closest('.comment-form');
        const statusEl = form.querySelector('.comment-img-status');
        if (!Array.isArray(form._webpImages)) form._webpImages = [];

        const remainingSlots = MAX_UPLOAD_IMAGES - form._webpImages.length;
        if (remainingSlots <= 0) {
            alert(`每則留言最多可附加 ${MAX_UPLOAD_IMAGES} 張圖片喔！`);
            imgInput.value = '';
            return;
        }

        const files = Array.from(imgInput.files).slice(0, remainingSlots);
        if (imgInput.files.length > remainingSlots) {
            alert(`已達上限 ${MAX_UPLOAD_IMAGES} 張，本次將為您加入前 ${remainingSlots} 張圖片。`);
        }

        statusEl.textContent = `正在轉換 ${files.length} 張 WebP...`;
        for (const file of files) {
            try {
                const res = await convertImageToWebP(file);
                form._webpImages.push({
                    blob: res.blob,
                    previewUrl: URL.createObjectURL(res.blob),
                    originalKB: res.originalKB,
                    webpKB: res.webpKB
                });
            } catch (err) {
                alert(`${file.name} 轉換失敗：${err.message}`);
            }
        }
        imgInput.value = '';
        renderCommentPendingImages(form);
    });

    // 留言與回覆框：僅桌機實體鍵盤按 Enter 送出（Shift + Enter 換行）；手機／平板按 Enter 保留正常換行
    postsContainer.addEventListener('keydown', (e) => {
        if (isTouchOrMobileDevice()) return;
        if (e.key !== 'Enter' || e.shiftKey) return;
        if (e.isComposing || e.keyCode === 229) return;
        const textarea = e.target.closest('.comment-textarea');
        if (!textarea) return;
        e.preventDefault();
        const form = textarea.closest('.comment-form');
        if (form) form.requestSubmit();
    });

    postsContainer.addEventListener('submit', async (e) => {
        const form = e.target.closest('.comment-form');
        if (!form) return;
        e.preventDefault();

        if (!state.user) return requireLoginPrompt();

        const postId = form.dataset.postId;
        const parentId = form.dataset.parentId || null;
        const textarea = form.querySelector('.comment-textarea');
        const videoInput = form.querySelector('.comment-video-input');
        const submitBtn = form.querySelector('.comment-submit-btn');
        const content = textarea.value.trim();
        const videoUrl = videoInput ? videoInput.value.trim() : '';

        if (!content) return;
        if (videoUrl && !isSafeHttpUrl(videoUrl)) {
            return alert('連結格式錯誤，請貼上以 https:// 開頭的正確分享連結！');
        }

        submitBtn.disabled = true;
        submitBtn.textContent = '送出中...';

        try {
            const uploadedUrls = [];
            if (Array.isArray(form._webpImages) && form._webpImages.length > 0) {
                for (let i = 0; i < form._webpImages.length; i++) {
                    submitBtn.textContent = `上傳圖片 (${i + 1}/${form._webpImages.length})...`;
                    const u = await uploadWebPToSupabase(form._webpImages[i].blob);
                    uploadedUrls.push(u);
                }
            }

            const { error } = await db.from('forum_comments').insert({
                post_id: postId,
                parent_id: parentId,
                user_id: state.user.id,
                author_nickname: state.profile.nickname,
                author_has_pet: state.profile.has_pet,
                content,
                image_url: serializeImageUrls(uploadedUrls),
                video_url: videoUrl || null
            });

            if (error) throw error;
            if (Array.isArray(form._webpImages)) {
                form._webpImages.forEach(item => { if (item.previewUrl) URL.revokeObjectURL(item.previewUrl); });
                form._webpImages = [];
            }
            state.expandedPosts.add(postId);
            state.hiddenCommentsPosts.delete(postId);
            await loadForumData();
        } catch (err) {
            alert('留言失敗：' + err.message);
            submitBtn.disabled = false;
            submitBtn.textContent = '送出留言';
        }
    });

    // =========================================================
    // 7. 發佈新貼文流程 (支援一次多選最多 20 張 WebP 壓縮上傳)
    // =========================================================
    postCatBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            postCatBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            state.selectedPostCategory = btn.dataset.cat;
        });
    });

    openNewPostBtn.addEventListener('click', () => {
        if (!state.user) return requireLoginPrompt();
        newPostModal.style.display = 'flex';
        postTitleInput.focus();
    });

    closeNewPostModal.addEventListener('click', () => {
        newPostModal.style.display = 'none';
    });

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

        const totalOrigKB = list.reduce((s, x) => s + x.originalKB, 0);
        const totalWebpKB = list.reduce((s, x) => s + x.webpKB, 0);
        postImagePreviewWrap.style.display = 'block';
        postImagePreviewGrid.innerHTML = list.map((item, idx) => `
            <div class="multi-preview-item">
                <img src="${item.previewUrl}" alt="待上傳圖片 ${idx + 1}">
                <span class="multi-preview-order">${idx + 1}</span>
                <button type="button" class="multi-preview-remove post-remove-img-btn" data-idx="${idx}" title="移除此張">×</button>
            </div>
        `).join('');
        postImageMetaText.innerHTML = `<i class="fas fa-check-circle"></i> 已選 ${list.length} / ${MAX_UPLOAD_IMAGES} 張 · WebP：${totalOrigKB} KB → ${totalWebpKB} KB`;
    }

    if (postImagePreviewGrid) {
        postImagePreviewGrid.addEventListener('click', (e) => {
            const btn = e.target.closest('.post-remove-img-btn');
            if (!btn) return;
            const idx = parseInt(btn.dataset.idx, 10);
            if (!Number.isNaN(idx) && state.pendingPostImages[idx]) {
                const removed = state.pendingPostImages.splice(idx, 1)[0];
                if (removed && removed.previewUrl) URL.revokeObjectURL(removed.previewUrl);
                renderPostPendingImages();
            }
        });
    }

    postImageInput.addEventListener('change', async () => {
        if (!postImageInput.files || postImageInput.files.length === 0) return;
        const remainingSlots = MAX_UPLOAD_IMAGES - state.pendingPostImages.length;
        if (remainingSlots <= 0) {
            alert(`每篇貼文最多可上傳 ${MAX_UPLOAD_IMAGES} 張圖片喔！`);
            postImageInput.value = '';
            return;
        }

        const files = Array.from(postImageInput.files).slice(0, remainingSlots);
        if (postImageInput.files.length > remainingSlots) {
            alert(`最多支援 ${MAX_UPLOAD_IMAGES} 張圖片，本次將為您加入前 ${remainingSlots} 張。`);
        }

        postImagePreviewWrap.style.display = 'block';
        postImageMetaText.textContent = `正在壓縮並轉換 ${files.length} 張圖片為 WebP...`;

        for (const file of files) {
            try {
                const { blob, originalKB, webpKB } = await convertImageToWebP(file);
                state.pendingPostImages.push({
                    blob,
                    previewUrl: URL.createObjectURL(blob),
                    originalKB,
                    webpKB
                });
            } catch (err) {
                alert(`${file.name} 轉換失敗：${err.message}`);
            }
        }
        postImageInput.value = '';
        renderPostPendingImages();
    });

    function resetPostImagePreview() {
        state.pendingPostImages.forEach(item => {
            if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
        });
        state.pendingPostImages = [];
        postImageInput.value = '';
        renderPostPendingImages();
    }

    removePostImageBtn.addEventListener('click', resetPostImagePreview);

    if (postContentInput) {
        if (isTouchOrMobileDevice()) {
            postContentInput.placeholder = '寫下您想分享的故事、疑問或細節...';
        }
        postContentInput.addEventListener('keydown', (e) => {
            if (isTouchOrMobileDevice()) return;
            if (e.key !== 'Enter' || e.shiftKey) return;
            if (e.isComposing || e.keyCode === 229) return;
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
        if (videoUrl && !isSafeHttpUrl(videoUrl)) {
            return alert('連結格式錯誤，請貼上以 https:// 開頭的正確分享連結！');
        }

        submitNewPostBtn.disabled = true;
        submitNewPostBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 發佈中...';

        try {
            const uploadedUrls = [];
            for (let i = 0; i < state.pendingPostImages.length; i++) {
                submitNewPostBtn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> 上傳圖片 (${i + 1}/${state.pendingPostImages.length})...`;
                const u = await uploadWebPToSupabase(state.pendingPostImages[i].blob);
                uploadedUrls.push(u);
            }

            const { data, error } = await db.from('forum_posts').insert({
                user_id: state.user.id,
                author_nickname: isAnonymous ? '匿名毛孩家長' : state.profile.nickname,
                author_has_pet: state.profile.has_pet,
                is_anonymous: isAnonymous,
                category: state.selectedPostCategory,
                title,
                content,
                image_url: serializeImageUrls(uploadedUrls),
                video_url: videoUrl || null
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
    // 8. 個人足跡專區 (我的貼文 / 留言 / 按讚 / 珍藏 + 獨立搜尋排序日期篩選)
    // =========================================================
    myActivityBtn.addEventListener('click', () => {
        if (!state.user) return requireLoginPrompt();
        const isShowing = myActivityPanel.style.display === 'block';
        if (isShowing) {
            closeActivityPanel();
        } else {
            myActivityPanel.style.display = 'block';
            myActivityBtn.classList.add('active');
            renderMyActivity();
            myActivityPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    });

    function closeActivityPanel() {
        myActivityPanel.style.display = 'none';
        myActivityBtn.classList.remove('active');
    }

    closeActivityBtn.addEventListener('click', closeActivityPanel);

    activityTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            activityTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            state.activeActivityTab = tab.dataset.tab;
            renderMyActivity();
        });
    });

    function renderMyActivity() {
        if (!state.user) return;
        const uid = state.user.id;

        const myPosts = state.posts.filter(p => p.user_id === uid && !p.is_deleted);
        const myComments = state.allComments.filter(c => c.user_id === uid && !c.is_deleted);

        const likedItems = [];
        state.posts.forEach(p => {
            if (!p.is_deleted && state.userLikes.has(`post:${p.id}`)) {
                likedItems.push({ type: 'post', id: p.id, postId: p.id, title: `[${p.category}] ${p.title}`, snippet: p.content, time: p.created_at, likes: p.likes_count || 0 });
            }
        });
        state.allComments.forEach(c => {
            if (!c.is_deleted && state.userLikes.has(`comment:${c.id}`)) {
                likedItems.push({ type: 'comment', id: c.id, postId: c.post_id, title: `留言 · ${c.author_nickname}`, snippet: c.content, time: c.created_at, likes: c.likes_count || 0 });
            }
        });

        const bookmarkedItems = [];
        state.posts.forEach(p => {
            if (!p.is_deleted && state.userBookmarks.has(`post:${p.id}`)) {
                bookmarkedItems.push({ type: 'post', id: p.id, postId: p.id, title: `[${p.category}] ${p.title}`, snippet: p.content, time: p.created_at, likes: p.likes_count || 0 });
            }
        });
        state.allComments.forEach(c => {
            if (!c.is_deleted && state.userBookmarks.has(`comment:${c.id}`)) {
                bookmarkedItems.push({ type: 'comment', id: c.id, postId: c.post_id, title: `珍藏留言 · ${c.author_nickname}`, snippet: c.content, time: c.created_at, likes: c.likes_count || 0 });
            }
        });

        document.getElementById('cntMyPosts').textContent = myPosts.length;
        document.getElementById('cntMyComments').textContent = myComments.length;
        document.getElementById('cntMyLikes').textContent = likedItems.length;
        document.getElementById('cntMyBookmarks').textContent = bookmarkedItems.length;

        let rawList = [];
        if (state.activeActivityTab === 'my-posts') {
            rawList = myPosts.map(p => ({ type: 'post', id: p.id, postId: p.id, title: `${p.is_anonymous ? '[匿名] ' : ''}[${p.category}] ${p.title}`, snippet: p.content, time: p.created_at, likes: p.likes_count || 0 }));
        } else if (state.activeActivityTab === 'my-comments') {
            rawList = myComments.map(c => ({ type: 'comment', id: c.id, postId: c.post_id, title: '我的留言', snippet: c.content, time: c.created_at, likes: c.likes_count || 0 }));
        } else if (state.activeActivityTab === 'my-likes') {
            rawList = likedItems;
        } else if (state.activeActivityTab === 'my-bookmarks') {
            rawList = bookmarkedItems;
        }

        const cleanQ = state.activityQuery.trim().replace(/[\u3105-\u3129\u02CA\u02C7\u02CB\u02D9]/g, '').trim().toLowerCase();
        let displayList = rawList.filter(item => {
            const matchText = !cleanQ || `${item.title} ${item.snippet}`.toLowerCase().includes(cleanQ);
            const matchDate = matchesDateFilter(item.time, state.activityDatePreset, state.activityDateFrom, state.activityDateTo);
            return matchText && matchDate;
        });

        switch (state.activitySort) {
            case 'oldest':
                displayList.sort((a, b) => new Date(a.time) - new Date(b.time));
                break;
            case 'likes_desc':
                displayList.sort((a, b) => (b.likes - a.likes) || (new Date(b.time) - new Date(a.time)));
                break;
            case 'likes_asc':
                displayList.sort((a, b) => (a.likes - b.likes) || (new Date(b.time) - new Date(a.time)));
                break;
            case 'newest':
            default:
                displayList.sort((a, b) => new Date(b.time) - new Date(a.time));
                break;
        }

        const hasActiveFilter = Boolean(cleanQ || state.activityDatePreset !== 'all' || state.activitySort !== 'newest');
        if (activityFilterSummary) {
            activityFilterSummary.textContent = (cleanQ || state.activityDatePreset !== 'all')
                ? `符合條件：${displayList.length} / ${rawList.length} 筆紀錄`
                : `共 ${rawList.length} 筆紀錄`;
        }
        if (activityResetFilterBtn) {
            activityResetFilterBtn.style.display = hasActiveFilter ? 'inline-flex' : 'none';
        }

        if (displayList.length === 0) {
            activityContentList.innerHTML = `<div style="text-align:center; color:#94a3b8; padding:24px;">${rawList.length > 0 ? '沒有符合此篩選條件的足跡紀錄，可調整關鍵字或日期範圍。' : '目前尚無相關紀錄'}</div>`;
            return;
        }

        activityContentList.innerHTML = displayList.map(item => `
            <div class="activity-item-card" data-jump-type="${item.type}" data-jump-id="${item.id}" data-jump-post="${item.postId}">
                <div style="overflow:hidden; flex:1;">
                    <div style="font-weight:700; color:#0f172a; font-size:14.5px; margin-bottom:4px;">
                        <span class="fsi-type-tag ${item.type === 'post' ? 'type-post' : 'type-comment'}">${item.type === 'post' ? '貼文' : '留言'}</span>
                        ${escapeHtml(item.title)}
                    </div>
                    <div class="fsi-snippet">${escapeHtml(item.snippet)}</div>
                    <div class="activity-item-meta">
                        <span><i class="far fa-clock"></i>${formatDateTime(item.time)}</span>
                        <span><i class="fas fa-heart"></i>${item.likes}</span>
                    </div>
                </div>
                <span style="font-size:12px; color:#0284c7; white-space:nowrap; font-weight:bold;">前往定位 <i class="fas fa-arrow-right"></i></span>
            </div>
        `).join('');
    }

    activityContentList.addEventListener('click', (e) => {
        const card = e.target.closest('.activity-item-card');
        if (!card) return;
        closeActivityPanel();
        focusForumTarget(card.dataset.jumpType, card.dataset.jumpId, card.dataset.jumpPost);
    });

    // =========================================================
    // 9. 討論區專屬搜尋欄 + 鍵盤選擇 + 雷達掃光定位動畫
    // =========================================================
    function buildForumSearchResults(query) {
        const q = query.trim().toLowerCase();
        if (!q) return [];
        const results = [];

        state.posts.forEach(p => {
            if (p.is_deleted) return;
            const hay = `${p.category} ${p.title} ${p.content} ${p.author_nickname}`.toLowerCase();
            if (hay.includes(q)) {
                results.push({
                    type: 'post',
                    id: p.id,
                    postId: p.id,
                    title: `[${p.category}] ${p.title}`,
                    snippet: p.content
                });
            }
        });

        state.allComments.forEach(c => {
            if (c.is_deleted) return;
            const hay = `${c.content} ${c.author_nickname}`.toLowerCase();
            if (hay.includes(q)) {
                results.push({
                    type: 'comment',
                    id: c.id,
                    postId: c.post_id,
                    title: `留言 · ${c.author_nickname}`,
                    snippet: c.content
                });
            }
        });

        return results.slice(0, 10);
    }

    function renderSearchDropdown() {
        const raw = searchInput.value.trim();
        const clean = raw.replace(/[\u3105-\u3129\u02CA\u02C7\u02CB\u02D9]/g, '').trim();
        searchClear.style.display = raw ? 'inline-block' : 'none';

        if (raw && !clean) return;
        searchKbIndex = -1;

        if (!clean) {
            searchDropdown.style.display = 'none';
            searchDropdown.innerHTML = '';
            return;
        }

        const results = buildForumSearchResults(clean);
        if (results.length === 0) {
            searchDropdown.innerHTML = `<div style="padding:14px; text-align:center; color:#94a3b8; font-size:13.5px;">找不到包含「${escapeHtml(clean)}」的討論內容</div>`;
            searchDropdown.style.display = 'block';
            return;
        }

        searchDropdown.innerHTML = results.map((r, i) => `
            <div class="forum-search-item" data-idx="${i}" data-type="${r.type}" data-id="${r.id}" data-post-id="${r.postId}">
                <div class="fsi-top">
                    <span class="fsi-type-tag ${r.type === 'post' ? 'type-post' : 'type-comment'}">${r.type === 'post' ? '貼文' : '留言'}</span>
                    <span>${escapeHtml(r.title)}</span>
                </div>
                <div class="fsi-snippet">${escapeHtml(r.snippet)}</div>
            </div>
        `).join('');
        searchDropdown.style.display = 'block';
    }

    searchInput.addEventListener('input', renderSearchDropdown);
    searchInput.addEventListener('focus', renderSearchDropdown);

    searchClear.addEventListener('click', () => {
        searchInput.value = '';
        searchClear.style.display = 'none';
        searchDropdown.style.display = 'none';
        searchInput.focus();
    });

    searchDropdown.addEventListener('click', (e) => {
        const item = e.target.closest('.forum-search-item');
        if (!item) return;
        searchDropdown.style.display = 'none';
        searchInput.blur();
        focusForumTarget(item.dataset.type, item.dataset.id, item.dataset.postId);
    });

    searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
        const items = searchDropdown.querySelectorAll('.forum-search-item');

        if (e.key === 'ArrowDown' && items.length > 0) {
            e.preventDefault();
            searchKbIndex = (searchKbIndex + 1) % items.length;
            updateSearchKbActive(items);
        } else if (e.key === 'ArrowUp' && items.length > 0) {
            e.preventDefault();
            searchKbIndex = (searchKbIndex - 1 + items.length) % items.length;
            updateSearchKbActive(items);
        } else if (e.key === 'Enter') {
            if (e.isComposing || e.keyCode === 229) return;
            e.preventDefault();
            if (searchKbIndex >= 0 && items[searchKbIndex]) {
                items[searchKbIndex].click();
            } else if (items.length > 0) {
                items[0].click();
            } else {
                searchBtn.click();
            }
        } else if (e.key === 'Escape') {
            searchDropdown.style.display = 'none';
        }
    });

    function updateSearchKbActive(items) {
        items.forEach((el, idx) => el.classList.toggle('kb-active', idx === searchKbIndex));
        if (items[searchKbIndex]) {
            items[searchKbIndex].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }

    searchBtn.addEventListener('click', () => {
        const clean = searchInput.value.trim().replace(/[\u3105-\u3129\u02CA\u02C7\u02CB\u02D9]/g, '').trim();
        if (!clean) return alert('請輸入討論區搜尋關鍵字！');
        const results = buildForumSearchResults(clean);
        searchDropdown.style.display = 'none';
        searchInput.blur();
        if (results.length > 0) {
            focusForumTarget(results[0].type, results[0].id, results[0].postId);
        } else {
            alert(`討論區中找不到與「${clean}」相關的貼文或留言。`);
        }
    });

    function focusForumTarget(type, targetId, postId) {
        if (state.category !== 'all') {
            state.category = 'all';
            categoryPills.forEach(p => p.classList.toggle('active', p.dataset.category === 'all'));
        }
        if (state.datePreset !== 'all') {
            state.dateFrom = '';
            state.dateTo = '';
            if (forumDateFrom) forumDateFrom.value = '';
            if (forumDateTo) forumDateTo.value = '';
            setForumDatePreset('all', false);
        }
        updateFilterToggleIndicator();

        if (postId) {
            state.expandedPosts.add(postId);
            state.hiddenCommentsPosts.delete(postId);
        }
        renderFeed();

        const domId = type === 'comment' ? `comment-${targetId}` : `post-${targetId}`;
        const el = document.getElementById(domId);
        if (!el) return;

        setTimeout(() => {
            const controlBar = document.querySelector('.forum-control-bar');
            const barHeight = controlBar ? controlBar.offsetHeight : 120;
            const targetTop = Math.max(0, el.getBoundingClientRect().top + window.pageYOffset - barHeight - 20);
            window.scrollTo({ top: targetTop, behavior: 'smooth' });

            setTimeout(() => {
                document.querySelectorAll('.forum-search-spotlight').forEach(node => {
                    node.classList.remove('forum-search-spotlight');
                });
                void el.offsetWidth;
                el.classList.add('forum-search-spotlight');
                setTimeout(() => {
                    el.classList.remove('forum-search-spotlight');
                }, 3600);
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
            state.expandedPosts.add(postId);
            focusForumTarget('post', postId, postId);
            return;
        }

        if (action === 'new') {
            state._urlHandled = true;
            if (state.user) {
                newPostModal.style.display = 'flex';
                postTitleInput.focus();
            } else {
                requireLoginPrompt();
            }
            return;
        }

        if (q) {
            state._urlHandled = true;
            searchInput.value = q;
            const results = buildForumSearchResults(q);
            if (results.length > 0) {
                focusForumTarget(results[0].type, results[0].id, results[0].postId);
            }
        }
    }

    // =========================================================
    // 10. 分類切換、回到頂端鈕、窄螢幕精簡吸頂列、4 組自訂下拉選單與初始化
    // =========================================================
    categoryPills.forEach(pill => {
        pill.addEventListener('click', () => {
            categoryPills.forEach(p => p.classList.remove('active'));
            pill.classList.add('active');
            state.category = pill.dataset.category;
            updateFilterToggleIndicator();
            renderFeed();
        });
    });

    // 懸浮回到頂端按鈕
    if (backToTopBtn) {
        function syncBackToTopVisibility() {
            const y = window.scrollY || window.pageYOffset || 0;
            backToTopBtn.classList.toggle('visible', y > 260);
        }
        window.addEventListener('scroll', syncBackToTopVisibility, { passive: true });
        syncBackToTopVisibility();

        backToTopBtn.addEventListener('click', () => {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });
    }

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
            const isExpanded = forumControlBar.classList.toggle('is-filter-expanded');
            filterToggleBtn.classList.toggle('active', isExpanded);
            filterToggleBtn.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
        });

        let isCompactSticky = false;
        function syncCompactStickyState() {
            const isNarrow = window.innerWidth <= 960;
            const y = window.scrollY || window.pageYOffset || 0;

            if (!isNarrow) {
                if (isCompactSticky) {
                    isCompactSticky = false;
                    forumControlBar.classList.remove('is-compact-sticky', 'is-filter-expanded');
                    filterToggleBtn.classList.remove('active');
                    filterToggleBtn.setAttribute('aria-expanded', 'false');
                }
                return;
            }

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
        window.addEventListener('resize', syncCompactStickyState, { passive: true });
        syncCompactStickyState();
    }

    const customDropdownConfigs = [
        { dropdown: sortDropdown, trigger: sortTrigger, menu: sortMenu, options: sortOptions, dataKey: 'sort', onSelect: (v) => setSortMode(v) },
        { dropdown: forumDateDropdown, trigger: forumDateTrigger, menu: forumDateMenu, options: forumDateOptions, dataKey: 'date', onSelect: (v) => setForumDatePreset(v, true) },
        { dropdown: activitySortDropdown, trigger: activitySortTrigger, menu: activitySortMenu, options: activitySortOptions, dataKey: 'sort', onSelect: (v) => setActivitySortMode(v, true) },
        { dropdown: activityDateDropdown, trigger: activityDateTrigger, menu: activityDateMenu, options: activityDateOptions, dataKey: 'date', onSelect: (v) => setActivityDatePreset(v, true) }
    ];

    function closeAllCustomDropdowns(exceptDropdown = null) {
        customDropdownConfigs.forEach(cfg => {
            if (!cfg.dropdown || !cfg.menu || !cfg.trigger) return;
            if (exceptDropdown && cfg.dropdown === exceptDropdown) return;
            cfg.dropdown.classList.remove('open');
            cfg.menu.style.display = 'none';
            cfg.trigger.setAttribute('aria-expanded', 'false');
        });
    }

    customDropdownConfigs.forEach(cfg => {
        if (!cfg.dropdown || !cfg.trigger || !cfg.menu) return;
        cfg.trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            const willOpen = cfg.menu.style.display === 'none';
            closeAllCustomDropdowns(willOpen ? cfg.dropdown : null);
            if (willOpen) {
                cfg.dropdown.classList.add('open');
                cfg.menu.style.display = 'block';
                cfg.trigger.setAttribute('aria-expanded', 'true');
            }
        });

        cfg.options.forEach(opt => {
            opt.addEventListener('click', (e) => {
                e.stopPropagation();
                cfg.onSelect(opt.dataset[cfg.dataKey]);
                closeAllCustomDropdowns();
            });
        });
    });

    document.addEventListener('click', (e) => {
        if (!e.target.closest('#forumSearchWrapper')) {
            searchDropdown.style.display = 'none';
        }
        if (!e.target.closest('.custom-sort-dropdown')) {
            closeAllCustomDropdowns();
        }
    });

    document.addEventListener('keydown', (e) => {
        if (imageLightbox.style.display === 'flex') {
            if (e.key === 'Escape') imageLightbox.style.display = 'none';
            else if (e.key === 'ArrowLeft') stepLightbox(-1);
            else if (e.key === 'ArrowRight') stepLightbox(1);
            return;
        }
        if (e.key === 'Escape') closeAllCustomDropdowns();
    });

    lightboxClose.addEventListener('click', () => { imageLightbox.style.display = 'none'; });
    imageLightbox.addEventListener('click', (e) => {
        if (e.target === imageLightbox) imageLightbox.style.display = 'none';
    });

    if (forumDateFrom) {
        forumDateFrom.addEventListener('change', () => {
            state.dateFrom = forumDateFrom.value;
            renderFeed();
        });
    }
    if (forumDateTo) {
        forumDateTo.addEventListener('change', () => {
            state.dateTo = forumDateTo.value;
            renderFeed();
        });
    }
    if (forumDateClearBtn) {
        forumDateClearBtn.addEventListener('click', () => {
            state.dateFrom = '';
            state.dateTo = '';
            if (forumDateFrom) forumDateFrom.value = '';
            if (forumDateTo) forumDateTo.value = '';
            setForumDatePreset('all', true);
        });
    }

    if (activitySearchInput) {
        activitySearchInput.addEventListener('input', () => {
            state.activityQuery = activitySearchInput.value;
            if (activitySearchClear) {
                activitySearchClear.style.display = state.activityQuery ? 'inline-block' : 'none';
            }
            renderMyActivity();
        });
    }
    if (activitySearchClear) {
        activitySearchClear.addEventListener('click', () => {
            state.activityQuery = '';
            if (activitySearchInput) {
                activitySearchInput.value = '';
                activitySearchInput.focus();
            }
            activitySearchClear.style.display = 'none';
            renderMyActivity();
        });
    }
    if (activityDateFrom) {
        activityDateFrom.addEventListener('change', () => {
            state.activityDateFrom = activityDateFrom.value;
            renderMyActivity();
        });
    }
    if (activityDateTo) {
        activityDateTo.addEventListener('change', () => {
            state.activityDateTo = activityDateTo.value;
            renderMyActivity();
        });
    }
    if (activityResetFilterBtn) {
        activityResetFilterBtn.addEventListener('click', () => {
            state.activityQuery = '';
            state.activityDateFrom = '';
            state.activityDateTo = '';
            if (activitySearchInput) activitySearchInput.value = '';
            if (activitySearchClear) activitySearchClear.style.display = 'none';
            if (activityDateFrom) activityDateFrom.value = '';
            if (activityDateTo) activityDateTo.value = '';
            setActivitySortMode('newest', false);
            setActivityDatePreset('all', false);
            renderMyActivity();
        });
    }

    db.auth.onAuthStateChange((_event, session) => {
        loadUserContext(session);
    });

    db.auth.getSession().then(({ data }) => {
        loadUserContext(data.session);
        loadForumData();
    });
});
