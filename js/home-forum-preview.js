// =========================================================
// 首頁討論區精選預覽引擎 (js/home-forum-preview.js)
// 只撈取 4 則貼文摘要，支援多圖張數標示，點擊卡片帶入 ?post=ID 跳轉 forum.html
// =========================================================
document.addEventListener('DOMContentLoaded', () => {
    const grid = document.getElementById('homeForumGrid');
    const sortPills = document.querySelectorAll('#previewSortPills .preview-pill');
    if (!grid) return;

    const db = (typeof supabaseClient !== 'undefined')
        ? supabaseClient
        : window.supabase.createClient(
            'https://lgmldvqahmldeiqnghxx.supabase.co',
            'sb_publishable_mOxugRr-BiPlt2zujAvqeA_W3x7IwN1'
        );

    let currentSort = 'newest';

    const CATEGORY_ICON = {
        '分享': 'fas fa-star',
        '提問': 'fas fa-question-circle',
        '聊天': 'fas fa-coffee',
        '求助': 'fas fa-exclamation-circle'
    };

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

    function formatShortDate(isoStr) {
        if (!isoStr) return '';
        const d = new Date(isoStr);
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        const hh = String(d.getHours()).padStart(2, '0');
        const mm = String(d.getMinutes()).padStart(2, '0');
        return `${m}/${day} ${hh}:${mm}`;
    }

    async function loadPreviewPosts() {
        grid.innerHTML = `<div class="preview-loading"><i class="fas fa-spinner fa-spin"></i> 正在載入討論話題...</div>`;

        let query = db
            .from('forum_posts')
            .select('id, category, title, content, author_nickname, author_has_pet, is_anonymous, image_url, video_url, likes_count, comments_count, created_at')
            .eq('is_deleted', false);

        if (currentSort === 'likes') {
            query = query
                .order('likes_count', { ascending: false })
                .order('created_at', { ascending: false });
        } else {
            query = query.order('created_at', { ascending: false });
        }

        const { data, error } = await query.limit(4);

        if (error) {
            grid.innerHTML = `
                <div class="preview-empty">
                    <i class="fas fa-exclamation-circle"></i> 目前暫時無法讀取討論區，請直接<a href="forum.html">前往完整討論區</a>查看。
                </div>`;
            return;
        }

        if (!data || data.length === 0) {
            grid.innerHTML = `
                <div class="preview-empty">
                    <i class="fas fa-paw"></i> 討論區剛開張！快點擊上方「我要發文」，成為第一位分享毛孩故事的家長吧～
                </div>`;
            return;
        }

        grid.innerHTML = data.map(post => {
            const isAnonymous = Boolean(post.is_anonymous);
            const displayAuthor = isAnonymous ? '匿名毛孩家長' : post.author_nickname;
            const badgeIcon = isAnonymous
                ? '<i class="fas fa-user-secret" style="color:#64748b;"></i>'
                : (post.author_has_pet
                    ? '<i class="fas fa-paw" style="color:#2d7a4f;"></i>'
                    : '<i class="fas fa-seedling" style="color:#10b981;"></i>');
            const catIconClass = CATEGORY_ICON[post.category] || 'fas fa-tag';

            let imgCount = 0;
            if (post.image_url) {
                const rawImg = String(post.image_url).trim();
                if (rawImg.startsWith('[')) {
                    try {
                        const arr = JSON.parse(rawImg);
                        if (Array.isArray(arr)) imgCount = arr.filter(Boolean).length;
                    } catch { imgCount = 1; }
                } else {
                    imgCount = 1;
                }
            }

            const mediaTags = [
                imgCount > 0 ? `<span class="preview-media-tag"><i class="fas fa-image"></i> ${imgCount > 1 ? `圖片 (${imgCount})` : '圖片'}</span>` : '',
                post.video_url ? '<span class="preview-media-tag"><i class="fas fa-video"></i> 影片</span>' : ''
            ].join('');

            const isAiDemo = /展示範例/.test(`${post.title || ''} ${post.content || ''}`);

            return `
                <a href="forum.html?post=${encodeURIComponent(post.id)}" class="preview-post-card">
                    <div class="preview-card-top">
                        <span class="preview-top-badges">
                            <span class="preview-cat-badge cat-${escapeHtml(post.category)}"><i class="${catIconClass}"></i> ${escapeHtml(post.category)}</span>
                            ${isAiDemo ? '<span class="preview-ai-badge" title="生成式 AI 輔助建立之展示範例"><i class="fas fa-robot"></i> AI 範例</span>' : ''}
                        </span>
                        <span class="preview-card-time">${formatShortDate(post.created_at)}</span>
                    </div>
                    <h4 class="preview-card-title">${escapeHtml(post.title)}</h4>
                    <p class="preview-card-excerpt">${escapeHtml(post.content)}</p>
                    <div class="preview-card-bottom">
                        <span class="preview-author">${badgeIcon} ${escapeHtml(displayAuthor)} ${mediaTags}</span>
                        <span class="preview-stats">
                            <span><i class="fas fa-heart" style="color:#e11d48;"></i> ${post.likes_count}</span>
                            <span><i class="fas fa-comment-dots" style="color:#0284c7;"></i> ${post.comments_count}</span>
                        </span>
                    </div>
                </a>`;
        }).join('');
    }

    sortPills.forEach(pill => {
        pill.addEventListener('click', () => {
            sortPills.forEach(p => p.classList.remove('active'));
            pill.classList.add('active');
            currentSort = pill.dataset.sort;
            loadPreviewPosts();
        });
    });

    loadPreviewPosts();
});
