// =========================================================
// 毛孩交流討論區核心引擎 (js/forum.js)
// 涵蓋：WebP 自動轉檔、影片連結嵌入、無限接續回覆串、智慧刪除、
//       個人足跡（獨立搜尋/排序/日期篩選）、4 組統一自訂下拉選單、
//       手機換行防誤送、窄螢幕下滑自動精簡吸頂列與定位動畫
// =========================================================

document.addEventListener('DOMContentLoaded', () => {
    const db = (typeof supabaseClient !== 'undefined')
        ? supabaseClient
        : window.supabase.createClient(
            'https://lgmldvqahmldeiqnghxx.supabase.co',
            'sb_publishable_mOxugRr-BiPlt2zujAvqeA_W3x7IwN1'
        );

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
        selectedPostCategory: '分享',
        pendingPostWebpBlob: null
    };

    // 排序設定表 (每項皆有高/低兩者選項，搭配 Font Awesome 向量圖示)
    const SORT_META = {
        newest: { icon: 'fas fa-clock sort-ic-date', label: '日期：最新優先' },
        oldest: { icon: 'fas fa-history sort-ic-date', label: '日期：最舊優先' },
        likes_desc: { icon: 'fas fa-heart sort-ic-like', label: '按讚人數：最多優先' },
        likes_asc: { icon: 'far fa-heart sort-ic-like', label: '按讚人數：最少優先' },
        comments_desc: { icon: 'fas fa-comments sort-ic-comment', label: '留言數量：最多優先' },
        comments_asc: { icon: 'far fa-comments sort-ic-comment', label: '留言數量：最少優先' }
    };

    // 日期設定表 (統一自訂下拉選單顯示)
    const DATE_META = {
        all: { icon: 'far fa-calendar sort-ic-date', label: '全部時間' },
        today: { icon: 'fas fa-calendar-day sort-ic-date', label: '今天' },
        '7d': { icon: 'fas fa-calendar-week sort-ic-date', label: '近 7 天' },
        '30d': { icon: 'far fa-calendar-alt sort-ic-date', label: '近 30 天' },
        custom: { icon: 'far fa-calendar-check sort-ic-comment', label: '指定日期' }
    };

    // 分類對應的 Font Awesome 圖示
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
    const postImagePreview = document.getElementById('postImagePreview');
    const postImageMetaText = document.getElementById('postImageMetaText');
    const removePostImageBtn = document.getElementById('removePostImageBtn');
    const submitNewPostBtn = document.getElementById('submitNewPostBtn');

    // 圖片燈箱 DOM
    const imageLightbox = document.getElementById('imageLightbox');
    const lightboxImg = document.getElementById('lightboxImg');
    const lightboxClose = document.getElementById('lightboxClose');

    // =========================================================
    // 1. 資安工具：XSS 防護（防複製解碼損壞）、觸控偵測、時間格式化、影片解析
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

    // 偵測是否為手機／平板等觸控裝置（觸控裝置按 Enter 一律保留換行，不攔截送出）
    function isTouchOrMobileDevice() {
        return window.matchMedia('(pointer: coarse)').matches ||
            window.matchMedia('(hover: none)').matches ||
            /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    }

    // 格式化留言內容：若開頭為「@暱稱 」，自動加上淡藍高亮標籤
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

    function renderVideoBlock(rawUrl) {
        if (!rawUrl || !isSafeHttpUrl(rawUrl)) return '';
        const url = rawUrl.trim();

        const ytMatch = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
        if (ytMatch && ytMatch[1]) {
            return `
                <div class="video-embed-container">
                    <iframe src="https://www.youtube.com/embed/${ytMatch[1]}" title="YouTube 影片"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen loading="lazy"></iframe>
                </div>`;
        }

        const gdMatch = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
        if (gdMatch && gdMatch[1]) {
            return `
                <div class="video-embed-container">
                    <iframe src="https://drive.google.com/file/d/${gdMatch[1]}/preview" title="Google Drive 影片" allow="autoplay" allowfullscreen loading="lazy"></iframe>
                </div>`;
        }

        const vimeoMatch = url.match(/vimeo\.com\/(\d+)/);
        if (vimeoMatch && vimeoMatch[1]) {
            return `
                <div class="video-embed-container">
                    <iframe src="https://player.vimeo.com/video/${vimeoMatch[1]}" title="Vimeo 影片" allowfullscreen loading="lazy"></iframe>
                </div>`;
        }

        return `
            <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="video-external-card">
                <i class="fas fa-play-circle" style="font-size: 22px;"></i>
                <span>點此開啟分享的外部影片連結 <i class="fas fa-external-link-alt"></i> (${escapeHtml(url.slice(0, 60))}${url.length > 60 ? '...' : ''})</span>
            </a>`;
    }

    // =========================================================
    // 2. 前端圖片轉 WebP 壓縮引擎 (節省 Supabase 儲存空間)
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

    async function removeImageFromStorage(publicUrl) {
        if (!publicUrl) return;
        const marker = '/storage/v1/object/public/forum-images/';
        const idx = publicUrl.indexOf(marker);
        if (idx === -1) return;
        const path = decodeURIComponent(publicUrl.slice(idx + marker.length));
        await db.storage.from('forum-images').remove([path]).catch(() => {});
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
    }

    // =========================================================
    // 4. 篩選、6 種高低排序與貼文列表渲染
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
                    <div class="comments-wrapper" id="comments-wrap-${post.id}" style="display: ${isExpanded ? 'block' : 'none'};">
                        ${renderCommentsSectionHtml(post.id, comments, true)}
                    </div>
                </article>`;
        }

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

                ${post.image_url && isSafeHttpUrl(post.image_url) ? `
                    <div class="post-media-image">
                        <img src="${escapeHtml(post.image_url)}" alt="貼文附圖" loading="lazy" class="zoomable-img">
                    </div>` : ''}

                ${post.video_url ? renderVideoBlock(post.video_url) : ''}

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

                <div class="comments-wrapper" id="comments-wrap-${post.id}" style="display: ${isExpanded ? 'block' : 'none'};">
                    ${renderCommentsSectionHtml(post.id, comments, false)}
                </div>
            </article>`;
    }

    function renderCommentsSectionHtml(postId, comments, isPostDeleted) {
        const topComments = comments.filter(c => !c.parent_id);
        const repliesMap = new Map();
        comments.filter(c => c.parent_id).forEach(r => {
            if (!repliesMap.has(r.parent_id)) repliesMap.set(r.parent_id, []);
            repliesMap.get(r.parent_id).push(r);
        });

        const commentHint = isTouchOrMobileDevice()
            ? '友善留言，請尊重彼此與毛孩...'
            : '友善留言，請尊重彼此與毛孩...（Enter 送出 / Shift + Enter 換行）';

        const formHtml = isPostDeleted ? '' : `
            <form class="comment-form" data-post-id="${postId}" data-parent-id="">
                <div class="comment-input-row">
                    <textarea class="comment-textarea" placeholder="${commentHint}" maxlength="1000" required></textarea>
                </div>
                <div class="comment-video-input-row" style="display: none;">
                    <input type="url" class="comment-video-input" placeholder="貼上 YouTube / Shorts / Google Drive 影片共用連結（選填）...">
                </div>
                <div class="comment-toolbar">
                    <div class="comment-media-controls">
                        <label class="comment-img-btn">
                            <i class="fas fa-image"></i> 附加圖片 (WebP)
                            <input type="file" class="comment-img-input" accept="image/*" hidden>
                        </label>
                        <button type="button" class="comment-video-toggle-btn">
                            <i class="fas fa-video"></i> 附加影片連結
                        </button>
                        <span class="comment-img-status" style="font-size:12px; color:#047857;"></span>
                    </div>
                    <button type="submit" class="comment-submit-btn">送出留言</button>
                </div>
                <div class="comment-guideline-hint">
                    <i class="fas fa-heart"></i> 友善原則：不人身攻擊、不惡意引戰；留言採會員暱稱顯示。
                </div>
            </form>`;

        if (topComments.length === 0) {
            return `${formHtml}<div style="font-size:13.5px; color:#94a3b8; text-align:center; padding:8px;">目前還沒有留言，快來搶頭香吧！</div>`;
        }

        const listHtml = topComments.map(c => {
            const replies = repliesMap.get(c.id) || [];
            return renderSingleCommentHtml(c, false, isPostDeleted) +
                replies.map(r => renderSingleCommentHtml(r, true, isPostDeleted)).join('');
        }).join('');

        return formHtml + listHtml;
    }

    function renderSingleCommentHtml(c, isReply, isPostDeleted = false) {
        const isOwner = state.user && state.user.id === c.user_id;
        const isLiked = state.userLikes.has(`comment:${c.id}`);
        const isBookmarked = state.userBookmarks.has(`comment:${c.id}`);
        const badgeIcon = c.author_has_pet
            ? '<i class="fas fa-paw" title="毛孩家長"></i>'
            : '<i class="fas fa-seedling" title="準備養狗"></i>';
        // 回覆無論點主留言或子回覆，都歸屬在同一個主留言串（parent_id = 主留言 id），可無限接續對話且維持版面整潔
        const threadParentId = isReply ? (c.parent_id || c.id) : c.id;
        const replyToName = isReply ? c.author_nickname : '';

        if (c.is_deleted) {
            return `
                <div class="comment-item ${isReply ? 'is-reply' : ''} is-soft-deleted" id="comment-${c.id}">
                    <div class="deleted-placeholder" style="padding:2px 0; font-size:13.5px;">
                        <i class="fas fa-ban"></i>
                        <span>此留言已刪除</span>
                    </div>
                </div>`;
        }

        return `
            <div class="comment-item ${isReply ? 'is-reply' : ''}" id="comment-${c.id}" data-comment-id="${c.id}" data-post-id="${c.post_id}">
                <div class="comment-header">
                    <div>
                        <span class="comment-author">${badgeIcon} ${escapeHtml(c.author_nickname)}</span>
                        <span class="post-time" style="margin-left:6px;">${formatDateTime(c.created_at)}</span>
                    </div>
                    ${isOwner ? `<button type="button" class="delete-btn delete-comment-btn" data-comment-id="${c.id}" data-post-id="${c.post_id}" style="padding:2px 8px; font-size:11.5px;"><i class="far fa-trash-alt"></i> 刪除</button>` : ''}
                </div>

                <div class="comment-content">${formatCommentContentHtml(c.content)}</div>

                ${c.image_url && isSafeHttpUrl(c.image_url) ? `
                    <img src="${escapeHtml(c.image_url)}" alt="留言圖片" class="comment-image-thumb zoomable-img" loading="lazy">` : ''}

                ${c.video_url ? `<div class="comment-video-wrap">${renderVideoBlock(c.video_url)}</div>` : ''}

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

    // =========================================================
    // 5. 事件委派：按讚、珍藏、展開留言、回覆、刪除、圖片放大
    // =========================================================
    postsContainer.addEventListener('click', async (e) => {
        // 展開/收起留言影片連結輸入框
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

        const zoomImg = e.target.closest('.zoomable-img');
        if (zoomImg) {
            lightboxImg.src = zoomImg.src;
            imageLightbox.style.display = 'flex';
            return;
        }

        const toggleBtn = e.target.closest('.toggle-comments-btn');
        if (toggleBtn) {
            const postId = toggleBtn.dataset.postId;
            if (state.expandedPosts.has(postId)) {
                state.expandedPosts.delete(postId);
            } else {
                state.expandedPosts.add(postId);
            }
            const wrap = document.getElementById(`comments-wrap-${postId}`);
            if (wrap) wrap.style.display = state.expandedPosts.has(postId) ? 'block' : 'none';
            return;
        }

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
                        <div class="comment-video-input-row" style="display: none;">
                            <input type="url" class="comment-video-input" placeholder="貼上 YouTube / Shorts / Google Drive 影片共用連結（選填）...">
                        </div>
                        <div class="comment-toolbar">
                            <div class="comment-media-controls">
                                <label class="comment-img-btn">
                                    <i class="fas fa-image"></i> 附圖 (WebP)
                                    <input type="file" class="comment-img-input" accept="image/*" hidden>
                                </label>
                                <button type="button" class="comment-video-toggle-btn">
                                    <i class="fas fa-video"></i> 影片連結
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

    postsContainer.addEventListener('change', async (e) => {
        const imgInput = e.target.closest('.comment-img-input');
        if (!imgInput || !imgInput.files[0]) return;
        const form = imgInput.closest('.comment-form');
        const statusEl = form.querySelector('.comment-img-status');
        try {
            statusEl.textContent = '轉換 WebP 中...';
            const res = await convertImageToWebP(imgInput.files[0]);
            form._webpBlob = res.blob;
            statusEl.innerHTML = `<i class="fas fa-check-circle"></i> 已轉 WebP (${res.originalKB}KB → ${res.webpKB}KB)`;
        } catch (err) {
            alert(err.message);
            imgInput.value = '';
            statusEl.textContent = '';
        }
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
            return alert('影片連結格式錯誤，請貼上以 https:// 開頭的正確分享連結！');
        }

        submitBtn.disabled = true;
        submitBtn.textContent = '送出中...';

        try {
            let imageUrl = null;
            if (form._webpBlob) {
                imageUrl = await uploadWebPToSupabase(form._webpBlob);
            }

            const { error } = await db.from('forum_comments').insert({
                post_id: postId,
                parent_id: parentId,
                user_id: state.user.id,
                author_nickname: state.profile.nickname,
                author_has_pet: state.profile.has_pet,
                content,
                image_url: imageUrl,
                video_url: videoUrl || null
            });

            if (error) throw error;
            state.expandedPosts.add(postId);
            await loadForumData();
        } catch (err) {
            alert('留言失敗：' + err.message);
            submitBtn.disabled = false;
            submitBtn.textContent = '送出留言';
        }
    });

    // =========================================================
    // 6. 發佈新貼文流程 (含 WebP 壓縮與共用影片連結驗證)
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

    postImageInput.addEventListener('change', async () => {
        const file = postImageInput.files[0];
        if (!file) return;
        try {
            postImageMetaText.textContent = '正在壓縮並轉換為 WebP...';
            postImagePreviewWrap.style.display = 'block';
            const { blob, originalKB, webpKB } = await convertImageToWebP(file);
            state.pendingPostWebpBlob = blob;
            postImagePreview.src = URL.createObjectURL(blob);
            postImageMetaText.innerHTML = `<i class="fas fa-check-circle"></i> 已轉為 WebP：${originalKB} KB → ${webpKB} KB`;
        } catch (err) {
            alert(err.message);
            resetPostImagePreview();
        }
    });

    function resetPostImagePreview() {
        state.pendingPostWebpBlob = null;
        postImageInput.value = '';
        postImagePreview.src = '';
        postImagePreviewWrap.style.display = 'none';
    }

    removePostImageBtn.addEventListener('click', resetPostImagePreview);

    // 發佈貼文內文框：僅桌機實體鍵盤按 Enter 送出（Shift + Enter 換行）；手機／平板按 Enter 保留正常換行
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
            return alert('影片連結格式錯誤，請貼上以 https:// 開頭的正確分享連結！');
        }

        submitNewPostBtn.disabled = true;
        submitNewPostBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 發佈中...';

        try {
            let imageUrl = null;
            if (state.pendingPostWebpBlob) {
                imageUrl = await uploadWebPToSupabase(state.pendingPostWebpBlob);
            }

            const { data, error } = await db.from('forum_posts').insert({
                user_id: state.user.id,
                author_nickname: isAnonymous ? '匿名毛孩家長' : state.profile.nickname,
                author_has_pet: state.profile.has_pet,
                is_anonymous: isAnonymous,
                category: state.selectedPostCategory,
                title,
                content,
                image_url: imageUrl,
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
    // 7. 個人足跡專區 (我的貼文 / 留言 / 按讚 / 珍藏 + 獨立搜尋排序日期篩選)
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

        // 1. 套用足跡專屬關鍵字篩選（過濾尚未組字完成的注音）
        const cleanQ = state.activityQuery.trim().replace(/[\u3105-\u3129\u02CA\u02C7\u02CB\u02D9]/g, '').trim().toLowerCase();
        let displayList = rawList.filter(item => {
            const matchText = !cleanQ || `${item.title} ${item.snippet}`.toLowerCase().includes(cleanQ);
            const matchDate = matchesDateFilter(item.time, state.activityDatePreset, state.activityDateFrom, state.activityDateTo);
            return matchText && matchDate;
        });

        // 2. 套用足跡排序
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

        // 3. 更新篩選摘要與重置鈕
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
    // 8. 討論區專屬搜尋欄 + 鍵盤選擇 + 專屬雷達掃光跳轉動畫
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

        if (type === 'comment' && postId) {
            state.expandedPosts.add(postId);
        }
        renderFeed();

        const domId = type === 'comment' ? `comment-${targetId}` : `post-${targetId}`;
        const el = document.getElementById(domId);
        if (!el) return;

        setTimeout(() => {
            // 動態計算上方吸頂控制列高度，確保無論貼文多長，頂部都能完整停在控制列下方 20px、絕不遮擋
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
    // 9. 分類切換、窄螢幕下滑自動精簡吸頂列、4 組統一自訂下拉選單與初始化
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

    // 窄螢幕 / 手機下滑精簡吸頂列：動態建立「篩選」收合鈕（免修改 forum.html）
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

            // 具遲滯區間 (y > 115 收合、y < 35 展開)，避免捲動邊界反覆閃動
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

    // 統一管理全頁面 4 組自訂下拉選單（開啟其一時自動關閉其餘選單）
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
        if (e.key === 'Escape') closeAllCustomDropdowns();
    });

    lightboxClose.addEventListener('click', () => { imageLightbox.style.display = 'none'; });
    imageLightbox.addEventListener('click', (e) => {
        if (e.target === imageLightbox) imageLightbox.style.display = 'none';
    });

    // 主討論區自訂日期起訖事件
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

    // 個人足跡專屬搜尋與自訂日期起訖事件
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
