// =========================================================
// 首頁討論區精選預覽引擎 (js/home-forum-preview.js)
// 只撈取 4 則貼文摘要，點擊卡片直接帶入 ?post=ID 跳轉 forum.html
// =========================================================
document.addEventListener('DOMContentLoaded', () => {
    const grid = document.getElementById('homeForumGrid');
    const sortPills = document.querySelectorAll('#previewSortPills .preview-pill');
    if (!grid) return;

    // 沿用 js/auth.js 建立好的 supabaseClient
    const db = (typeof supabaseClient !== 'undefined')
        ? supabaseClient
        : window.supabase.createClient(
            'https://lgmldvqahmldeiqnghxx.supabase.co',
            'sb_publishable_mOxugRr-BiPlt2zujAvqeA_W3x7IwN1'
        );

    let currentSort = 'newest';

    function escapeHtml(str) {
        if (!str) return '';
        return String(str)
            .replace(/&/g, '&')
            .replace(/</g, '<')
            .replace(/>/g, '>')
            .replace(/"/g, '"')
            .replace(/'/g, ''');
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
        grid.innerHTML = `<div class="preview-loading">🐾 正在載入討論話題...</div>`;

        let query = db
            .from('forum_posts')
            .select('id, category, title, content, author_nickname, author_has_pet, image_url, video_url, likes_count, comments_count, created_at')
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
                    目前暫時無法讀取討論區，請直接<a href="forum.html">前往完整討論區</a>查看。
                </div>`;
            return;
        }

        if (!data || data.length === 0) {
            grid.innerHTML = `
                <div class="preview-empty">
                    🐾 討論區剛開張！快點擊上方「我要發文」，成為第一位分享毛孩故事的家長吧～
                </div>`;
            return;
        }

        grid.innerHTML = data.map(post => {
            const badgeIcon = post.author_has_pet ? '🐾' : '🌱';
            const mediaTags = [
                post.image_url ? '<span class="preview-media-tag">📷 圖片</span>' : '',
                post.video_url ? '<span class="preview-media-tag">🎬 影片</span>' : ''
            ].join('');

            return `
                <a href="forum.html?post=${encodeURIComponent(post.id)}" class="preview-post-card">
                    <div class="preview-card-top">
                        <span class="preview-cat-badge cat-${escapeHtml(post.category)}">${escapeHtml(post.category)}</span>
                        <span class="preview-card-time">${formatShortDate(post.created_at)}</span>
                    </div>
                    <h4 class="preview-card-title">${escapeHtml(post.title)}</h4>
                    <p class="preview-card-excerpt">${escapeHtml(post.content)}</p>
                    <div class="preview-card-bottom">
                        <span class="preview-author">${badgeIcon} ${escapeHtml(post.author_nickname)} ${mediaTags}</span>
                        <span class="preview-stats">
                            <span>❤️ ${post.likes_count}</span>
                            <span>💬 ${post.comments_count}</span>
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
