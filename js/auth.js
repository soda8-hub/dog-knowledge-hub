// ==========================================
// 1. 初始化 Supabase 用戶端 (變數改名為 supabaseClient 避免衝突)
// ==========================================
const supabaseUrl = 'https://lgmldvqahmldeiqnghxx.supabase.co';
const supabaseKey = 'sb_publishable_mOxugRr-BiPlt2zujAvqeA_W3x7IwN1';
const supabaseClient = window.supabase.createClient(supabaseUrl, supabaseKey);

// ==========================================
// 2. 抓取 DOM 元素與全域狀態宣告
// ==========================================
document.addEventListener('DOMContentLoaded', () => {
    // 按鈕與彈窗 DOM
    const loginBtn = document.getElementById('loginBtn');
    const loginBtnText = document.getElementById('loginBtnText');
    const authModal = document.getElementById('authModal');
    const closeModal = document.getElementById('closeModal');
    
    const step1 = document.getElementById('step1-login');
    const step2 = document.getElementById('step2-verify');
    const step3 = document.getElementById('step3-profile');
    
    const authEmail = document.getElementById('authEmail');
    const authPassword = document.getElementById('authPassword');
    const togglePassword = document.getElementById('togglePassword');
    const sendCodeBtn = document.getElementById('sendCodeBtn');
    const forgotPasswordBtn = document.getElementById('forgotPasswordBtn'); 
    
    const otpCode = document.getElementById('otpCode');
    const verifyLoginBtn = document.getElementById('verifyLoginBtn');
    const backToLoginBtn = document.getElementById('backToLoginBtn');
    const otpTimerDisplay = document.getElementById('otpTimerDisplay');
    const resendCodeBtn = document.getElementById('resendCodeBtn');
    
    const profileNickname = document.getElementById('profileNickname');
    const randomNameBtn = document.getElementById('randomNameBtn');
    const statusNoPet = document.getElementById('statusNoPet');
    const statusHasPet = document.getElementById('statusHasPet');
    const petSelectorArea = document.getElementById('petSelectorArea');
    const petList = document.getElementById('petList');
    const addPetBtn = document.getElementById('addPetBtn');
    const finishProfileBtn = document.getElementById('finishProfileBtn');
    const logoutBtn = document.getElementById('logoutBtn');
    const deleteAccountBtn = document.getElementById('deleteAccountBtn'); 

    // 狀態變數
    let currentUser = null;
    let isNewUser = false;
    let hasPet = true; 
    let currentOtp = ''; 
    let countdownInterval = null;
    let resetDeleteConfirmBox = () => {};

    // ==========================================
    // 密碼顯示/隱藏切換功能 (Font Awesome 版本)
    // ==========================================
    if (togglePassword && authPassword) {
        togglePassword.addEventListener('click', () => {
            const isMasked = authPassword.style.webkitTextSecurity === 'disc';
            if (isMasked) {
                authPassword.style.webkitTextSecurity = 'none';
                authPassword.style.textSecurity = 'none';
                togglePassword.className = 'fas fa-eye';
                togglePassword.title = "隱藏密碼";
            } else {
                authPassword.style.webkitTextSecurity = 'disc';
                authPassword.style.textSecurity = 'disc';
                togglePassword.className = 'fas fa-eye-slash';
                togglePassword.title = "顯示密碼";
            }
        });
    }

    // ==========================================
    // 倒數計時器邏輯
    // ==========================================
    function startOtpTimer(seconds) {
        clearInterval(countdownInterval);
        let timeLeft = seconds;
        
        if (verifyLoginBtn) {
            verifyLoginBtn.disabled = false;
            verifyLoginBtn.textContent = "驗證並登入";
            verifyLoginBtn.style.opacity = "1";
            verifyLoginBtn.style.cursor = "pointer";
        }

        if (otpTimerDisplay) {
            otpTimerDisplay.textContent = `剩餘時間：${timeLeft} 秒`;
            otpTimerDisplay.style.color = "#d9534f";
        }

        countdownInterval = setInterval(() => {
            timeLeft--;
            if (timeLeft > 0) {
                if (otpTimerDisplay) otpTimerDisplay.textContent = `剩餘時間：${timeLeft} 秒`;
            } else {
                clearInterval(countdownInterval);
                if (otpTimerDisplay) {
                    otpTimerDisplay.textContent = "驗證碼已失效，請返回上一步重新獲取";
                    otpTimerDisplay.style.color = "#999999";
                }
                if (verifyLoginBtn) {
                    verifyLoginBtn.disabled = true;
                    verifyLoginBtn.textContent = "驗證碼已過期";
                    verifyLoginBtn.style.opacity = "0.5";
                    verifyLoginBtn.style.cursor = "not-allowed";
                }
            }
        }, 1000);
    }

    // ==========================================
    // 3. 統一風格自訂毛孩品種下拉選單（與討論區圓角圖示風格一致）
    // ==========================================
    const BREED_GROUPS = [
        {
            label: '大型犬',
            icon: 'fas fa-dog breed-ic-large',
            items: ['黃金獵犬', '拉布拉多', '哈士奇', '德國牧羊犬', '台灣土狗']
        },
        {
            label: '中型犬',
            icon: 'fas fa-dog breed-ic-medium',
            items: ['柴犬', '法國鬥牛犬', '柯基犬', '邊境牧羊犬']
        },
        {
            label: '小型犬',
            icon: 'fas fa-paw breed-ic-small',
            items: ['吉娃娃', '博美', '貴賓犬', '比熊犬']
        },
        {
            label: '其他',
            icon: 'fas fa-pen breed-ic-other',
            items: ['其他']
        }
    ];

    const KNOWN_BREED_META = {};
    BREED_GROUPS.forEach(group => {
        group.items.forEach(name => {
            KNOWN_BREED_META[name] = {
                icon: group.icon,
                displayLabel: name === '其他' ? '其他 (自行輸入)' : name
            };
        });
    });

    function closeAllBreedDropdowns(exceptDropdown = null) {
        document.querySelectorAll('.pet-breed-dropdown.open').forEach(dd => {
            if (exceptDropdown && dd === exceptDropdown) return;
            dd.classList.remove('open');
            const m = dd.querySelector('.pet-breed-menu');
            const t = dd.querySelector('.pet-breed-trigger');
            if (m) m.style.display = 'none';
            if (t) t.setAttribute('aria-expanded', 'false');
        });
    }

    document.addEventListener('click', (e) => {
        if (!e.target.closest('.pet-breed-dropdown')) {
            closeAllBreedDropdowns();
        }
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeAllBreedDropdowns();
    });

    function buildBreedMenuHtml() {
        return BREED_GROUPS.map(group => {
            const optionsHtml = group.items.map(name => {
                const label = name === '其他' ? '其他 (自行輸入)' : name;
                return `
                    <li class="pet-breed-option" role="option" data-breed="${name}">
                        <i class="${group.icon}"></i>
                        <span>${label}</span>
                    </li>`;
            }).join('');
            return `
                <li class="pet-breed-group-label">${group.label}</li>
                ${optionsHtml}`;
        }).join('');
    }

    const cachedBreedMenuHtml = buildBreedMenuHtml();

    function createPetRow(defaultBreed = '柴犬', defaultCount = 1) {
        const row = document.createElement('div');
        row.className = 'pet-row';

        row.innerHTML = `
            <div class="pet-row-main">
                <input type="hidden" class="pet-breed" value="柴犬">
                <div class="pet-breed-dropdown">
                    <button type="button" class="pet-breed-trigger" aria-haspopup="listbox" aria-expanded="false">
                        <span class="pet-breed-current"></span>
                        <i class="fas fa-chevron-down pet-breed-chevron"></i>
                    </button>
                    <ul class="pet-breed-menu" role="listbox" style="display: none;">
                        ${cachedBreedMenuHtml}
                    </ul>
                </div>
                <input type="number" class="pet-count modal-input" value="${defaultCount}" min="1" max="10" title="數量">
                <button class="remove-pet-btn" type="button" title="移除"><i class="fas fa-trash-alt"></i></button>
            </div>
            <input type="text" class="other-breed-input modal-input" style="display: none;" placeholder="請自行輸入毛孩品種名稱...">
        `;

        const hiddenInput = row.querySelector('.pet-breed');
        const dropdown = row.querySelector('.pet-breed-dropdown');
        const trigger = row.querySelector('.pet-breed-trigger');
        const currentSpan = row.querySelector('.pet-breed-current');
        const menu = row.querySelector('.pet-breed-menu');
        const options = row.querySelectorAll('.pet-breed-option');
        const otherInput = row.querySelector('.other-breed-input');

        function selectBreed(value, shouldFocusOther = false) {
            const isKnown = Object.prototype.hasOwnProperty.call(KNOWN_BREED_META, value);
            const selectedVal = isKnown ? value : '其他';
            const meta = KNOWN_BREED_META[selectedVal];

            hiddenInput.value = selectedVal;
            currentSpan.innerHTML = `<i class="${meta.icon}"></i><span>${meta.displayLabel}</span>`;
            options.forEach(opt => {
                opt.classList.toggle('active', opt.dataset.breed === selectedVal);
            });

            if (selectedVal === '其他') {
                otherInput.style.display = 'block';
                if (!isKnown && value) {
                    otherInput.value = value;
                }
                if (shouldFocusOther) otherInput.focus();
            } else {
                otherInput.style.display = 'none';
                otherInput.value = '';
            }
        }

        selectBreed(defaultBreed, false);

        trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            const willOpen = menu.style.display === 'none';
            closeAllBreedDropdowns(willOpen ? dropdown : null);
            if (willOpen) {
                dropdown.classList.add('open');
                menu.style.display = 'block';
                trigger.setAttribute('aria-expanded', 'true');
                setTimeout(() => {
                    menu.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }, 40);
            } else {
                closeAllBreedDropdowns();
            }
        });

        options.forEach(opt => {
            opt.addEventListener('click', (e) => {
                e.stopPropagation();
                selectBreed(opt.dataset.breed, opt.dataset.breed === '其他');
                closeAllBreedDropdowns();
            });
        });

        row.querySelector('.remove-pet-btn').addEventListener('click', () => {
            closeAllBreedDropdowns();
            row.remove();
        });
        return row;
    }

    // ==========================================
    // 4. 監聽登入狀態改變 (Header 連動)
    // ==========================================
    if (supabaseClient) {
        supabaseClient.auth.onAuthStateChange(async (event, session) => {
            if (session && session.user) {
                currentUser = session.user;
                const { data, error } = await supabaseClient
                    .from('profiles')
                    .select('nickname, has_pet')
                    .eq('id', currentUser.id)
                    .single();
                
                if (data) {
                    if (loginBtnText) {
                        loginBtnText.innerHTML = '';
                        const icon = document.createElement('i');
                        icon.className = data.has_pet ? 'fas fa-paw' : 'fas fa-seedling';
                        icon.style.marginRight = '6px';
                        loginBtnText.appendChild(icon);
                        loginBtnText.appendChild(document.createTextNode(`${data.nickname} ▾`));
                    }
                    isNewUser = (data.nickname === '毛孩好朋友');
                }
            } else {
                currentUser = null;
                if (loginBtnText) {
                    loginBtnText.innerHTML = '<i class="fas fa-user" style="margin-right: 4px;"></i> 登入 / 註冊';
                }
            }
        });
    }

    // ==========================================
    // 5. Enter 鍵觸發送出功能
    // ==========================================
    const triggerClickOnEnter = (inputElement, buttonElement) => {
        if (!inputElement || !buttonElement) return;
        inputElement.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                buttonElement.click();
            }
        });
    };
    triggerClickOnEnter(authEmail, sendCodeBtn);
    triggerClickOnEnter(authPassword, sendCodeBtn);
    triggerClickOnEnter(otpCode, verifyLoginBtn);

    // ==========================================
    // 6. 彈窗開啟與關閉邏輯
    // ==========================================
    if (loginBtn) {
        loginBtn.addEventListener('click', async () => {
            authModal.style.display = 'flex';
            resetDeleteConfirmBox();
            
            if (currentUser) {
                step1.style.display = 'none';
                step2.style.display = 'none';
                step3.style.display = 'block';

                const { data: profile } = await supabaseClient.from('profiles').select('*').eq('id', currentUser.id).single();
                if (profile) {
                    profileNickname.value = profile.nickname;
                    hasPet = profile.has_pet;
                    if (hasPet) {
                        statusHasPet.classList.add('active');
                        statusNoPet.classList.remove('active');
                        petSelectorArea.style.display = 'block';
                    } else {
                        statusNoPet.classList.add('active');
                        statusHasPet.classList.remove('active');
                        petSelectorArea.style.display = 'none';
                    }
                }

                petList.innerHTML = ''; 
                const { data: pets } = await supabaseClient.from('user_pets').select('*').eq('user_id', currentUser.id);
                if (pets && pets.length > 0) {
                    pets.forEach(pet => petList.appendChild(createPetRow(pet.breed, pet.count)));
                } else if (hasPet) {
                    petList.appendChild(createPetRow()); 
                }
            } else {
                step1.style.display = 'block';
                step2.style.display = 'none';
                step3.style.display = 'none';
            }
        });
    }

    if (closeModal) {
        closeModal.addEventListener('click', () => {
            authModal.style.display = 'none';
            closeAllBreedDropdowns();
            resetDeleteConfirmBox();
            clearInterval(countdownInterval);
        });
    }
    
    window.addEventListener('click', (e) => {
        if (e.target === authModal) {
            authModal.style.display = 'none';
            closeAllBreedDropdowns();
            resetDeleteConfirmBox();
            clearInterval(countdownInterval);
        }
    });

    // ==========================================
    // 7. 步驟一：送出帳密 (嚴謹 Email 驗證與貼心防呆)
    // ==========================================
    if (sendCodeBtn) {
        sendCodeBtn.addEventListener('click', async () => {
            let email = authEmail.value.trim().toLowerCase(); 
            const password = authPassword.value;

            const strictEmailRegex = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,6}$/;

            if (!email) {
                alert("信箱欄位不能是空的喔！請輸入您的 Email。");
                return;
            }
            
            if (!strictEmailRegex.test(email)) {
                alert("信箱格式錯誤！請輸入完整且正確的電子郵件地址（例如：yourname@gmail.com）。\n請注意不要有空格或特殊字元。");
                return;
            }

            const emailParts = email.split('@');
            if (emailParts.length === 2) {
                const domain = emailParts[1];
                let suggestedDomain = "";

                const typoMap = {
                    "gmail.com": ["gamil.com", "gmal.com", "gemal.com", "gmai.com", "gamil.con", "gmol.com"],
                    "yahoo.com.tw": ["yaho.com.tw", "yahoo.com.t", "yahoo.tw", "yaho.tw"],
                    "hotmail.com": ["hotmal.com", "hotmai.com", "hormail.com"],
                    "outlook.com": ["outlok.com", "outloo.com", "outlool.com", "outllok.com", "outkook.com"]
                };

                for (const [correct, typos] of Object.entries(typoMap)) {
                    if (typos.includes(domain)) {
                        suggestedDomain = correct;
                        break;
                    }
                }

                if (suggestedDomain) {
                    const confirmFix = confirm(`【信箱拼字檢查】\n您輸入的信箱網域是 @${domain}，請問是否為 @${suggestedDomain} 的筆誤？\n\n• 點擊「確定」：系統將為您自動更正並繼續登入。\n• 點擊「取消」：確認無誤，維持使用您原本輸入的信箱。`);
                    
                    if (confirmFix) {
                        authEmail.value = emailParts[0] + '@' + suggestedDomain;
                        email = authEmail.value.trim().toLowerCase(); 
                    }
                }
            }

            if (password.length < 8) {
                alert("為了您的帳號安全，請輸入至少 8 碼的密碼！");
                return;
            }

            sendCodeBtn.textContent = '連線中...';
            sendCodeBtn.disabled = true;

            let { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
            
            if (error && error.message.includes("Invalid login")) {
                const signupRes = await supabaseClient.auth.signUp({ email, password });
                error = signupRes.error;
                data = signupRes.data;
            }

            sendCodeBtn.textContent = '下一步 (獲取驗證碼)';
            sendCodeBtn.disabled = false;

            if (error) {
                if (error.message.includes("User already registered")) {
                    alert("此 Email 已被註冊，但您輸入的密碼錯誤！請重新確認。");
                } else if (error.message.includes("invalid format") || error.message.includes("Unable to validate email address")) {
                    alert("系統無法辨識此信箱格式，此信箱可能無效或不存在！\n請檢查是否有打錯字，或換一個信箱試試。");
                } else {
                    alert(`連線發生錯誤：${error.message}`);
                }
                return;
            } 
            
            currentOtp = Math.floor(100000 + Math.random() * 900000).toString();
            alert(`[系統展示模式]\n已發送驗證碼至 ${email}\n\n您的動態驗證碼為：${currentOtp}\n(請於 60 秒內輸入)`);
            
            step1.style.display = 'none';
            step2.style.display = 'block';
            
            startOtpTimer(60);
            setTimeout(() => otpCode.focus(), 100); 
        });
    }

    // 忘記密碼
    if (forgotPasswordBtn) {
        forgotPasswordBtn.addEventListener('click', () => {
            alert("[系統提示] 忘記密碼功能需串接真實 SMTP 發信伺服器。\n若遺失密碼，請聯繫系統管理員進行後台重置。");
        });
    }

    // ==========================================
    // 8. 步驟二：驗證碼核對、重新發送與返回按鈕
    // ==========================================
    if (verifyLoginBtn) {
        verifyLoginBtn.addEventListener('click', () => {
            if (otpCode.value === currentOtp) {
                clearInterval(countdownInterval);
                if (isNewUser) {
                    step2.style.display = 'none';
                    step3.style.display = 'block';
                    petList.innerHTML = ''; 
                    petList.appendChild(createPetRow()); 
                } else {
                    alert("歡迎回來！");
                    authModal.style.display = 'none';
                    window.location.reload(); 
                }
            } else {
                alert("驗證碼錯誤，請重新確認！\n(若忘記驗證碼，可點擊下方的「重新發送」)");
                otpCode.value = '';
                otpCode.focus();
            }
        });
    }

    if (resendCodeBtn) {
        resendCodeBtn.addEventListener('click', () => {
            const email = authEmail.value.trim().toLowerCase();
            currentOtp = Math.floor(100000 + Math.random() * 900000).toString();
            
            alert(`[系統展示模式 - 重新發送]\n已發送新驗證碼至 ${email}\n\n您的最新動態驗證碼為：${currentOtp}\n(請於 60 秒內輸入)`);
            
            otpCode.value = '';
            startOtpTimer(60);
            otpCode.focus();
        });
    }

    if (backToLoginBtn) {
        backToLoginBtn.addEventListener('click', () => {
            step2.style.display = 'none';
            step1.style.display = 'block';
            clearInterval(countdownInterval);
        });
    }

    // ==========================================
    // 9. 步驟三：多寵物暱稱產生器與狀態切換
    // ==========================================
    if (randomNameBtn) {
        randomNameBtn.addEventListener('click', () => {
            let baseName = "毛孩"; 
            if (hasPet) {
                const petRows = document.querySelectorAll('.pet-row');
                const selectedBreeds = [];
                petRows.forEach(row => {
                    let val = row.querySelector('.pet-breed').value;
                    if (val === '其他') {
                        val = row.querySelector('.other-breed-input').value.trim() || '神秘狗狗';
                    }
                    if (val && !selectedBreeds.includes(val)) selectedBreeds.push(val);
                });

                if (selectedBreeds.length === 1) baseName = selectedBreeds[0];
                else if (selectedBreeds.length === 2) baseName = `${selectedBreeds[0]}與${selectedBreeds[1]}`;
                else if (selectedBreeds.length >= 3) baseName = `${selectedBreeds[0]}等毛孩`;
                else baseName = "汪星人";
            } else {
                baseName = "新手";
            }

            const prefixes = ['奔跑的', '可愛的', '調皮的', '霸氣', '資深的', '熱愛', '迷茫的', '開心的'];
            const suffixes = ['小隊長', '拔拔', '麻麻', '奴才', '守護者', '探險家', '好朋友', '鏟屎官'];
            const prefix = prefixes[Math.floor(Math.random() * prefixes.length)];
            const suffix = suffixes[Math.floor(Math.random() * suffixes.length)];
            profileNickname.value = `${prefix}${baseName}${suffix}`;
        });
    }

    if (statusNoPet) {
        statusNoPet.addEventListener('click', () => {
            statusNoPet.classList.add('active');
            statusHasPet.classList.remove('active');
            petSelectorArea.style.display = 'none';
            closeAllBreedDropdowns();
            hasPet = false;
        });
    }

    if (statusHasPet) {
        statusHasPet.addEventListener('click', () => {
            statusHasPet.classList.add('active');
            statusNoPet.classList.remove('active');
            petSelectorArea.style.display = 'block';
            hasPet = true;
        });
    }

    if (addPetBtn) {
        addPetBtn.addEventListener('click', () => {
            closeAllBreedDropdowns();
            petList.appendChild(createPetRow());
        });
    }

    // ==========================================
    // 10. 最終寫入資料庫與登出功能
    // ==========================================
    if (finishProfileBtn) {
        finishProfileBtn.addEventListener('click', async () => {
            finishProfileBtn.textContent = '儲存中...';
            finishProfileBtn.disabled = true;

            const nickname = profileNickname.value;

            await supabaseClient
                .from('profiles')
                .update({ nickname: nickname, has_pet: hasPet })
                .eq('id', currentUser.id);

            await supabaseClient.from('user_pets').delete().eq('user_id', currentUser.id);

            if (hasPet) {
                const petRows = document.querySelectorAll('.pet-row');
                const petData = [];
                petRows.forEach(row => {
                    let breed = row.querySelector('.pet-breed').value;
                    if (breed === '其他') {
                        breed = row.querySelector('.other-breed-input').value.trim() || '未命名品種';
                    }
                    const count = row.querySelector('.pet-count').value;
                    petData.push({
                        user_id: currentUser.id,
                        breed: breed,
                        count: parseInt(count)
                    });
                });
                if (petData.length > 0) {
                    await supabaseClient.from('user_pets').insert(petData);
                }
            }

            alert("設定儲存成功！");
            authModal.style.display = 'none';
            window.location.reload(); 
        });
    }

    if (logoutBtn) {
        logoutBtn.addEventListener('click', async () => {
            if (confirm("確定要登出帳號嗎？")) {
                await supabaseClient.auth.signOut();
                alert("已成功登出！");
                window.location.reload();
            }
        });
    }

    // ==========================================
    // 11. 危險操作：註銷帳號（須重新輸入登入密碼二次驗證）
    // ==========================================
    if (deleteAccountBtn && deleteAccountBtn.parentElement) {
        const deleteConfirmBox = document.createElement('div');
        deleteConfirmBox.id = 'deleteConfirmBox';
        deleteConfirmBox.className = 'delete-confirm-box';
        deleteConfirmBox.style.display = 'none';
        deleteConfirmBox.innerHTML = `
            <p class="delete-confirm-warn">
                <i class="fas fa-exclamation-triangle"></i>
                帳號註銷後，您的個人檔案、毛孩資料與討論區紀錄將<strong>永久刪除且無法復原</strong>。請輸入登入密碼確認身分：
            </p>
            <div class="delete-pwd-wrap">
                <input type="text" id="deleteConfirmPassword" class="modal-input delete-pwd-input" placeholder="請輸入您的登入密碼" autocomplete="off" data-lpignore="true" style="-webkit-text-security: disc; text-security: disc;">
                <i id="toggleDeletePassword" class="fas fa-eye-slash delete-pwd-eye" title="顯示密碼"></i>
            </div>
            <div class="delete-confirm-actions">
                <button type="button" id="cancelDeleteAccountBtn" class="delete-cancel-btn">取消</button>
                <button type="button" id="confirmDeleteAccountBtn" class="delete-execute-btn">
                    <i class="fas fa-trash-alt"></i> 確認永久註銷
                </button>
            </div>
        `;
        deleteAccountBtn.parentElement.appendChild(deleteConfirmBox);

        const deletePwdInput = deleteConfirmBox.querySelector('#deleteConfirmPassword');
        const toggleDeletePwd = deleteConfirmBox.querySelector('#toggleDeletePassword');
        const cancelDeleteBtn = deleteConfirmBox.querySelector('#cancelDeleteAccountBtn');
        const confirmDeleteBtn = deleteConfirmBox.querySelector('#confirmDeleteAccountBtn');

        resetDeleteConfirmBox = () => {
            deleteConfirmBox.style.display = 'none';
            deletePwdInput.value = '';
            deletePwdInput.style.webkitTextSecurity = 'disc';
            deletePwdInput.style.textSecurity = 'disc';
            toggleDeletePwd.className = 'fas fa-eye-slash delete-pwd-eye';
            toggleDeletePwd.title = '顯示密碼';
            confirmDeleteBtn.disabled = false;
            confirmDeleteBtn.innerHTML = '<i class="fas fa-trash-alt"></i> 確認永久註銷';
        };

        toggleDeletePwd.addEventListener('click', () => {
            const isMasked = deletePwdInput.style.webkitTextSecurity === 'disc';
            if (isMasked) {
                deletePwdInput.style.webkitTextSecurity = 'none';
                deletePwdInput.style.textSecurity = 'none';
                toggleDeletePwd.className = 'fas fa-eye delete-pwd-eye';
                toggleDeletePwd.title = '隱藏密碼';
            } else {
                deletePwdInput.style.webkitTextSecurity = 'disc';
                deletePwdInput.style.textSecurity = 'disc';
                toggleDeletePwd.className = 'fas fa-eye-slash delete-pwd-eye';
                toggleDeletePwd.title = '顯示密碼';
            }
        });

        deleteAccountBtn.addEventListener('click', () => {
            const willOpen = deleteConfirmBox.style.display === 'none';
            if (willOpen) {
                closeAllBreedDropdowns();
                deleteConfirmBox.style.display = 'block';
                setTimeout(() => {
                    deleteConfirmBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    deletePwdInput.focus();
                }, 40);
            } else {
                resetDeleteConfirmBox();
            }
        });

        cancelDeleteBtn.addEventListener('click', resetDeleteConfirmBox);

        deletePwdInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                confirmDeleteBtn.click();
            }
        });

        confirmDeleteBtn.addEventListener('click', async () => {
            if (!currentUser || !currentUser.email) {
                alert('無法取得目前登入資訊，請重新登入後再試。');
                return;
            }
            const pwd = deletePwdInput.value;
            if (!pwd) {
                alert('請先輸入您的登入密碼以確認註銷身分！');
                deletePwdInput.focus();
                return;
            }

            confirmDeleteBtn.disabled = true;
            confirmDeleteBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 驗證密碼中...';

            // 1. 先向 Supabase 重新驗證密碼是否正確
            const { error: authError } = await supabaseClient.auth.signInWithPassword({
                email: currentUser.email,
                password: pwd
            });

            if (authError) {
                alert('密碼錯誤！為了保護您的帳號安全，已中止註銷操作，請重新確認密碼。');
                deletePwdInput.value = '';
                deletePwdInput.focus();
                confirmDeleteBtn.disabled = false;
                confirmDeleteBtn.innerHTML = '<i class="fas fa-trash-alt"></i> 確認永久註銷';
                return;
            }

            // 2. 密碼驗證通過，執行帳號與資料永久刪除
            confirmDeleteBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 刪除資料中...';
            const { error: delError } = await supabaseClient.rpc('delete_my_account');

            if (delError) {
                alert('註銷失敗：' + delError.message);
                confirmDeleteBtn.disabled = false;
                confirmDeleteBtn.innerHTML = '<i class="fas fa-trash-alt"></i> 確認永久註銷';
            } else {
                await supabaseClient.auth.signOut();
                alert('密碼驗證通過，您的帳戶與相關資料已徹底刪除。期待您未來再次加入！');
                window.location.reload();
            }
        });
    }
});
