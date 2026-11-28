    document.addEventListener('DOMContentLoaded', () => {
        // Supabase 请求优先使用一级域名转接，故障时回退旧域名
        const SUPABASE_ANON_KEY = 'sb_publishable_wH0spS1pkkrKe6pu7AwUKA_2cSK95rG';
        let supabase = null;
        // ======================= 辅助函数 =======================
        function escapeHtml(str) {
            if (!str) return '';
            return str.replace(/[&<>]/g, m => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;' }[m] || m));
        }
        // 获取当前真实用户昵称（从 profiles 表）
        async function getCurrentUserNickname() {
            if (!supabase) return null;
            const { data: { user }, error: userError } = await supabase.auth.getUser();
            if (userError || !user) return null;
            const { data, error } = await supabase
                .from('profiles')
                .select('username')
                .eq('uid', user.id)
                .maybeSingle();
            if (error || !data) return null;
            return data.username;
        }
        // ======================= 认证UI =======================
        let currentAuthMode = 'login';
        let modal, modalTitle, loginEmail, loginPassword, authError, switchBtn, submitBtn, closeModalBtn, nicknameInput = null;
        function updateModalForMode() {
            if (currentAuthMode === 'login') {
                modalTitle.innerText = '登录';
                switchBtn.innerText = '去登录';
                submitBtn.innerText = '登录';
                if (nicknameInput) { nicknameInput.remove(); nicknameInput = null; }
                loginEmail.placeholder = "电子邮箱";
            } else {
                modalTitle.innerText = '注册';
                switchBtn.innerText = '去注册';
                submitBtn.innerText = '注册';
                if (!nicknameInput) {
                    nicknameInput = document.createElement('input');
                    nicknameInput.type = 'text';
                    nicknameInput.id = 'regNickname';
                    nicknameInput.placeholder = '请输入昵称（2-20个字符）';
                    nicknameInput.autocomplete = 'off';
                    loginEmail.insertAdjacentElement('afterend', nicknameInput);
                }
            }
        }
        function showAuthModal(mode = 'login') {
            currentAuthMode = mode;
            updateModalForMode();
            loginEmail.value = '';
            loginPassword.value = '';
            if (nicknameInput) nicknameInput.value = '';
            authError.innerText = '';
            modal.classList.add('active');
        }
        function hideAuthModal() { modal.classList.remove('active'); }
        // 注册
        async function register(email, password, username) {
            if (!email || !password || !username) return "请填写邮箱、密码和昵称";
            if (!supabase) return "系统未连接，请检查网络";
            try {
                const { data: existing, error: queryError } = await supabase
                    .from('profiles')
                    .select('username')
                    .eq('username', username)
                    .maybeSingle();
                if (queryError) throw queryError;
                if (existing) return "该昵称已被使用";
                const { data: authData, error: signUpError } = await supabase.auth.signUp({
                    email: email,
                    password: password,
                    options: { data: { username: username } }
                });
                if (signUpError) {
                    if (signUpError.message.includes('already registered')) return "该邮箱已注册，请直接登录";
                    throw signUpError;
                }
                if (!authData.user) throw new Error("注册失败");
                const { error: profileError } = await supabase
                    .from('profiles')
                    .insert({ uid: authData.user.id, username: username });
                if (profileError) throw profileError;
                return true;
            } catch(err) {
                console.error(err);
                return err.message || "注册失败，请重试";
            }
        }
        // 登录
        async function login(email, password) {
            if (!email || !password) return "请填写邮箱和密码";
            if (!supabase) return "系统未连接，请检查网络";
            try {
                const { error } = await supabase.auth.signInWithPassword({ email, password });
                if (error) throw error;
                return true;
            } catch(err) {
                return err.message || "登录失败，请重试";
            }
        }
        async function logout() {
            if (supabase) await supabase.auth.signOut();
            // 登出时清除 localStorage 中的用户名
            localStorage.removeItem('iodine_current_user');
            updateAuthUI();
        }
        async function handleAuthSubmit() {
            const email = loginEmail.value.trim();
            const password = loginPassword.value;
            if (!email || !password) {
                authError.innerText = '请填写邮箱和密码';
                return;
            }
            if (currentAuthMode === 'register') {
                const nickname = nicknameInput ? nicknameInput.value.trim() : '';
                if (!nickname) {
                    authError.innerText = '请填写昵称';
                    return;
                }
                authError.innerText = '正在注册...';
                const result = await register(email, password, nickname);
                if (result === true) {
                    hideAuthModal();
                    updateAuthUI();
                } else {
                    authError.innerText = result;
                }
            } else {
                authError.innerText = '正在登录...';
                const result = await login(email, password);
                if (result === true) {
                    hideAuthModal();
                    updateAuthUI();
                } else {
                    authError.innerText = result;
                }
            }
        }
        // 更新右上角用户区域（基于真实会话）
        async function updateAuthUI() {
            const authArea = document.getElementById('authArea');
            if (!authArea) return;
            if (!supabase) {
                authArea.innerHTML = '<button class="auth-btn" type="button" disabled title="请检查登录服务连接">🔐 云端登录暂不可用</button>';
                return;
            }
            const user = await getCurrentUserNickname();
            if (user) {
                // 登录成功，将用户名写入 localStorage（供丹道化学游戏读取）
                localStorage.setItem('iodine_current_user', user);
                authArea.innerHTML = `
                    <div class="user-info">
                        <span class="user-name">👤 ${escapeHtml(user)}</span>
                        <button class="logout-btn" id="logoutBtn">退出</button>
                    </div>
                `;
                const logoutBtn = document.getElementById('logoutBtn');
                if (logoutBtn) {
                    const newBtn = logoutBtn.cloneNode(true);
                    logoutBtn.parentNode.replaceChild(newBtn, logoutBtn);
                    newBtn.addEventListener('click', (e) => {
                        e.preventDefault();
                        logout();
                    });
                }
            } else {
            // 登出时清除 localStorage 中的用户名
                localStorage.removeItem('iodine_current_user');
                authArea.innerHTML = `<button class="auth-btn" id="openAuthBtn">🔐 登录 / 注册</button>`;
                const openBtn = document.getElementById('openAuthBtn');
                if (openBtn) {
                    const newBtn = openBtn.cloneNode(true);
                    openBtn.parentNode.replaceChild(newBtn, openBtn);
                    newBtn.addEventListener('click', () => showAuthModal('login'));
                }
            }
        }
        // ======================= 游戏展示 =======================
                const iodineGames = [
            { id:1, name:"丹道化学Pro", emoji:"🧪🔥", tag:"炼丹模拟", desc:"收集五金八石，翻阅典籍，炼制灵丹！探索地图，解锁配方，登上排行榜。", link:"games/dandao-chemistry/", newWindow:false },
            { id:2, name:"元素大战僵尸Pro·物质炼金", emoji:"🧟🧠", tag:"化学塔防+RPG", desc:"全面重制！18 种元素（换行/产电子/减速/溅射/光环/护盾/暴击/电池各不相同）、11 种化学僵尸与 3 个化学 Boss；击杀掉落真实反应产物，在炼金实验室电解/还原/裂解提取单质解锁新元素。30 秒发育期后僵尸成潮，撑得越久解锁越多。", link:"games/evz/", newWindow:false },
            { id:3, name:"相转移大作战", emoji:"💧❄⚡", tag:"热力学棋局", desc:"全面重制！4×4 相图（固/液/气/等离子 × 亲水/两亲/亲油/不溶）上移动物质：升温、加压、换溶剂，把它赶进自己的目标格并撑过对手一回合。每张牌实时预览落点与距目标格数，人机/双人同屏，物质图鉴与相变知识随打随学。", link:"games/phase-shift/", newWindow:false },
            { id:7, name:"化境争霸", emoji:"⚔️⚗️", tag:"领地争夺", desc:"全新重制版！六边形战场上用真实化学式单位争夺领地：酸碱中和 / 电化学 / 元素争霸三模式、三档 AI、双人同屏，含撤销存档、pH 环境色战场与战斗粒子特效。", link:"games/chem-territory/", newWindow:false },
            { id:9, name:"化学海龟汤", emoji:"🐢", tag:"推理猜谜", desc:"化学版海龟汤！根据谜面推理化学物质/反应/现象，AI主持人月见八千代出题，沉浸式悬疑推理体验。手机电脑均可畅玩！", link:"games/chem-turtle-soup/", newWindow:false },
            { id:10, name:"元素大战僵尸·经典版", emoji:"🧟⚗️", tag:"经典塔防", desc:"经典PvZ式元素塔防！部署碳、镁、钠等元素守卫实验室，重温最初的元素战争。", link:"evz.html", newWindow:false },
            { id:11, name:"化境争霸 · 战争卡牌", emoji:"⚔️🧪", tag:"氧化还原对战", desc:"全新重制的红蓝卡牌战争！50名军团角色（氧化剂vs还原剂）、10种技能（护盾/连击/剧毒/自爆…）、14张反应卡。三线战场，支持人机对战与同屏双人热座PvP！", link:"games/chem-territory-v2/", newWindow:false },
            { id:12, name:"咒术回战 · 轮回转盘", emoji:"🎡", tag:"穿越生存", desc:"转盘决定出身，沿怀玉、涩谷和新宿等时间线成长。在 2.5D 街区用摇杆移动、罗盘转向，按术式范围、蓄力与冷却出招。停止操作时战斗时间停住，可主动推进或开启自动战斗。支持剧情生存与对战模式。", link:"games/jujutsu-roulette/", newWindow:false },
            { id:4, name:"碳链工坊", emoji:"🧬", tag:"有机合成解谜", desc:"把起始分子一步步合成到目标分子！16 种真实反应（Grignard 加成、Aldol 缩合、Diels-Alder 成环、Jones 强氧化、光照卤代、脱水成烯……），20 关从醇延长一直做到带环酯；结构式按标准骨架式绘制，每一步都有可用性提示与反应式预览，支持撤销、提示、星级评级与进度存档。", link:"games/chain-craft/", newWindow:false },
            { id:5, name:"反应对决", emoji:"⚗️", tag:"化学反应卡牌", desc:"60 种物质 × 67 条真实化学方程式驱动的对决策略卡牌！双槽放料即可引发反应，能反应的牌会亮起绿框并实时预览伤害；产物带特效——气体逸出削对手能量、沉淀生成护盾、成水回复生命，配错组合则「逸散」自伤。含 8 种操作卡（加热/通电/催化/加压/冷却/中和/过滤/搅拌）、三档 AI，以及手牌保底与「换手牌」机制，绝不会因手牌无法反应而卡死。", link:"games/reaction-duel/", newWindow:false },
            { id:6, name:"元素跃迁", emoji:"🎲", tag:"周期表飞行棋", desc:"把元素周期律做成飞行棋！52 格环形赛道，四大家族各 4 枚棋子，掷出 6 才能激发上路；踩到反应格抽化学事件卡（放热前进、催化剂加速、惰性气体冻结……），绕场一周归位，连出三个 6 会被电离回巢，集齐 4 枚触发胜利。", link:"games/element-leap/", newWindow:false },
            { id:8, name:"离子竞技场", emoji:"⚛️", tag:"动作 RPG", desc:"florr.io 的化学版！操控原子核在水溶液/酸性/碱性/有机/等离子五大区域求生，化学物质化作电子绕核旋转、碰撞伤敌；击杀化合物怪物掉落稀有电子与物质，9 级稀有度、合成台、技能树与自动装备备战一应俱全。", link:"games/ion-arena/", newWindow:false },
            { id:14, name:"键能对决 PLUS", emoji:"⚔️", tag:"格斗对战", desc:"基于氢队《键能对决》改编：12 位元素角色 × 6 座反应舱，帧精确的连段、取消、投技与防御分级；气槽超必、三局两胜、稳定度判定，三档 AI 与同屏双人。", link:"games/bond-duel-plus/", newWindow:false },
            { id:15, name:"元素自走棋", emoji:"♟️", tag:"策略自走棋", desc:"6×8 棋盘上的元素军团！招募 12 种元素、三层羁绊（族 / 周期 / 区块）自动生效，电负性差 ≥1.8 的相邻单位触发离子键合击；商店刷新、合成升星、人口上限随等级成长，逐回合对抗越来越强的对手。", link:"games/element-autochess/", newWindow:false },
            { id:16, name:"Phigros Web", emoji:"🎵", tag:"音乐节奏", desc:"碘队自制的下落式音游！四条会平移、旋转、隐现的判定线，TAP / DRAG / HOLD / FLICK 四种音符全支持；判定窗口 80ms，Perfect / Good / Bad / Miss 与 Phi 评级齐备，自动演奏可当观赏模式。三首原创曲全部由 WebAudio 实时合成——零素材、零版权，画面与音乐严格同源同步。", link:"games/phigros-web/", newWindow:false }
        ];
        /* 四款「开发中」游戏已全部重构完成并迁入 iodineGames，此数组留空 */
        const iodineDevGames = [
        ];
                const toolsGames = [
            { id:1, name:"正多面体与阿基米德多面体 3D 展示", emoji:"🔷", tag:"3D几何", desc:"交互式3D展示正多面体（柏拉图立体）与阿基米德多面体，支持旋转缩放，探索化学晶体学中的几何结构！", link:"tools/polyhedrons/", newWindow:false },
            { id:2, name:"IodineScope 晶体结构浏览器", emoji:"💎", tag:"晶体学", desc:"553个晶体结构3D浏览器！球棍/空间填充/配位多面体三模式渲染，按元素检索，对称性还原，实时配位数与键长——化竞必备！", link:"tools/iodinescope/", newWindow:false },
            { id:3, name:"IodineScope 移动版", emoji:"📱", tag:"晶体学·触屏", desc:"IodineScope 手机版！触屏优化，手机上随时旋转查看晶体结构、检索元素组成、测量原子距离。", link:"tools/iodinescope-mobile/", newWindow:false }
        ];
                const hydrogenGames = [
            { id:1, name:"化境探雷", emoji:"💣", tag:"有机化学", desc:"三维有机化学扫雷！在蜂窝（L1）、立方体（L2）等3D结构中排雷，答对化学题获得积分。内含酸碱棋对战与快问快答模式，积分商店解锁更多挑战。", link:"氢队游戏/化境探雷/", newWindow:false },
            { id:2, name:"Chemcraft: 元素觉醒", emoji:"⚗️", tag:"化学反应", desc:"化学反应卡牌策略游戏！收集元素，合成化合物，用真实的化学反应击败对手。支持单人挑战AI（四档难度）和双人PvP对战，61条化学反应等你探索。手机电脑均可畅玩！", link:"氢队游戏/chemcraft-beta/", newWindow:false },
            { id:3, name:"有机过熟 Organic Overcooked", emoji:"🍳", tag:"有机合成", desc:"灵感来自《胡闹厨房》——不过这次你的'厨房'是有机实验室！根据订单选择正确的试剂和反应顺序，在时间耗尽前合成目标分子。支持单人闯关和双人合作，Simple→Hard→Hell 难度递增，你能撑到第几关？", link:"氢队游戏/有机过熟/", newWindow:false },
            { id:4, name:"丹道化学", emoji:"🔮", tag:"古代化学", desc:"穿越到古代炼丹房！收集五金八石（金银铜铁朱砂雄黄……），翻阅《黄帝九鼎》《周易参同契》等古代典籍，用真实的化学知识完成炼丹任务。还能在世界地图上寻找矿产、解锁技能树，在古代炼金术与现代化学之间自由穿梭！", link:"氢队游戏/丹道化学/", newWindow:false },
            { id:5, name:"环己烷大作战", emoji:"♟️", tag:"立体化学", desc:"立体化学变成了策略棋盘！支持AI人机对战（三种难度）和双人PvP。用 SN2、消除、加成等试剂卡在环己烷椅式构象上占领位点，翻转构象逆转战局！", link:"氢队游戏/环己烷大作战/", newWindow:false },
            { id:6, name:"pKa酸性吞噬 Acid Arena", emoji:"🧪", tag:"酸碱化学", desc:"酸碱大乱斗 agar.io！你控制一个分子在酸池里游泳——遇到 pKa 比你大的（酸性更弱的），一口吞掉它变大；遇到 pKa 比你小的，赶紧跑！从羧酸到磺酸，7 个关卡帮你把 pKa 大小牢牢记住。", link:"氢队游戏/酸性吞噬/", newWindow:false },
            { id:7, name:"元素大战僵尸 Elements vs. Zombies", emoji:"🧟", tag:"元素性质", desc:"PvZ 的化学版！用元素周期表上的元素守卫你的实验室——钠发火球、氟放毒气、氦做盾牌。每种元素都有独特的化学属性加成，需要消耗'电子'资源来部署。僵尸正在靠近，准备好你的元素防线了吗？", link:"氢队游戏/元素大战僵尸/", newWindow:false },
            { id:11, name:"元素大战僵尸 · 新版", emoji:"🧟‍♂️", tag:"元素性质 · 重制", desc:"氢队重制的元素大战僵尸新版！PvZ 化学塔防全面翻新——钠发火球、氟放毒气、氦做盾牌，每种元素都有独特化学属性加成，消耗'电子'资源部署防线。经典玩法保留，手感与表现升级，来试试新版防线！（旧版经典版仍在下方列表）", link:"氢队游戏/元素大战僵尸-新版/", newWindow:false },
            { id:8, name:"CChO 考纲可视化", emoji:"📊", tag:"竞赛考纲 v6", desc:"CChO 中国化学奥林匹克基本要求交互式知识图谱（v6 · 2024 修订版）！共 95 项考点 · 8 大类，题库 526 道（国初 283 + 决赛 110 + IChO 理论 133），原题图片与答案解析完整收录，按考点分类浏览、串联考纲—真题—教材。已解除登录限制，全部功能开箱即用；附使用指南与更新日志。", link:"氢队游戏/考纲可视化/", newWindow:false },
            { id:9, name:"酸碱大冒险 Acid and Base", emoji:"⚗️", tag:"双人合作", desc:"双人合作平台跳跃全新升级！酸人（绿）与碱人（蓝）各守其道——酸人碰碱、碱人碰酸即死，只有同类物质才能安全收集。H₂O 护盾、HCl/HNO₃ 加速、NaOH 弹跳、Li 缩小穿越狭缝；★必需品集齐出口才会打开，两人需同时到达各自出口。三大关卡（初始反应 / 双重阶梯 / 元素炼狱）+ 单人无尽模式，手机触屏可玩！", link:"氢队游戏/acid-base-beta/", newWindow:false },
            { id:10, name:"化学溶解大师 ChemFlow", emoji:"🧪", tag:"闯关解谜", desc:"用试剂溶解难溶固体，引导水流到容器！60关闯关模式+无限模式，涵盖酸碱反应、王水、铵盐溶解等真实化学知识。", link:"氢队游戏/dissolver/", newWindow:false },
            { id:12, name:"氢队化学实验室 · 训练 01", emoji:"🔬", tag:"第一人称 3D 实验", desc:"在氢队第一人称 3D 实验室里做鉴别！六瓶无色未知液摆在面前：取管、吸液、互滴、观察，靠实验证据推断它们的真实身份。本关辅助保持滴管竖直而非考查姿态，每孔只允许两瓶各一滴，至少四组证据才能唯一确定。含 2008 与 2023 IChO 互滴鉴别关卡，手机与 PC 共用同一套训练。", link:"氢队游戏/化学实验室3D/", newWindow:false },
            { id:13, name:"键能对决 · 元素格斗实验室", emoji:"⚔️", tag:"元素格斗", desc:"让性质，成为你的招式！六种元素（H / O / Na / Cl / C / Fe）、四座反应舱——以化学性质为灵感的街机格斗小游戏。选定元素与反应场景（普通实验室 / 高温坩埚台 / 密闭反应舱 / 低温液氮舱），条件直接决定策略；含入门 / 标准 / 训练三档模式与完整 AI 对抗。", link:"氢队游戏/键能对决/", newWindow:false },
            { id:14, name:"HTST 可视化解析 · 第7届", emoji:"📖", tag:"竞赛讲解", desc:"第 7 届 HTST（氢队标准化测试）十题完整合卷可视化解析！由氢队助教小科逐题讲解，正文中埋了可展开的「知识彩蛋」关键词，点开即可看到本题逻辑、教材依据与关联真题——适合配合原卷逐题复盘，把每一道题吃透。", link:"氢队游戏/HTST讲解/", newWindow:false }
        ];
        /* 碘队游戏卡片图标：原创 inline SVG 微反应动效（SMIL，无外部依赖） */
        const GAME_ICONS = {
            1: `<div class="gi gi-dandao"><svg viewBox="0 0 120 120" aria-hidden="true">
<defs>
<radialGradient id="ddGlow" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#ffd98a" stop-opacity=".9"/><stop offset="55%" stop-color="#f59e0b" stop-opacity=".3"/><stop offset="100%" stop-color="#f59e0b" stop-opacity="0"/></radialGradient>
<linearGradient id="ddBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#c08a4a"/><stop offset="40%" stop-color="#8a5a2c"/><stop offset="100%" stop-color="#3d2410"/></linearGradient>
<linearGradient id="ddRim" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#8a5a25"/><stop offset="28%" stop-color="#f7dda0"/><stop offset="52%" stop-color="#c9963f"/><stop offset="100%" stop-color="#6d451a"/></linearGradient>
<linearGradient id="ddL1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#6ee7d7"/><stop offset="100%" stop-color="#047857"/></linearGradient>
<linearGradient id="ddL2" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fde68a"/><stop offset="100%" stop-color="#b45309"/></linearGradient>
<linearGradient id="ddL3" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fca5a5"/><stop offset="100%" stop-color="#991b1b"/></linearGradient>
<clipPath id="ddClip"><path d="M32 57 H88 L80 88 Q60 98 40 88 Z"/></clipPath>
</defs>
<g transform="translate(60 68) scale(1.18) translate(-60 -68)">
<g transform="translate(60 74)"><g><animateTransform attributeName="transform" type="scale" values="1;1.12;1" dur="3.8s" repeatCount="indefinite"/><circle r="42" fill="url(#ddGlow)"/></g></g>
<path d="M41 88 l-7 15 h9 l5 -12 z" fill="#5c3a18"/>
<path d="M60 92 l0 15 h9 l0 -15 z" fill="#6d451c"/>
<path d="M79 88 l7 15 h-9 l-5 -12 z" fill="#5c3a18"/>
<path d="M32 57 H88 L80 88 Q60 98 40 88 Z" fill="url(#ddBody)"/>
<g clip-path="url(#ddClip)">
<rect x="30" y="58" width="60" height="36" fill="url(#ddL1)"/>
<rect x="30" y="58" width="60" height="36" fill="url(#ddL2)" opacity="0"><animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="0;.28;.4;.56;.68;1" dur="4.6s" repeatCount="indefinite"/></rect>
<rect x="30" y="58" width="60" height="36" fill="url(#ddL3)" opacity="0"><animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="0;.58;.7;.84;.92;1" dur="4.6s" repeatCount="indefinite"/></rect>
<circle cx="50" cy="82" r="3" fill="#f0fdfa" opacity="0"><animate attributeName="cy" values="84;62" dur="2.2s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;.95;0" keyTimes="0;.25;1" dur="2.2s" repeatCount="indefinite"/></circle>
<circle cx="62" cy="84" r="2.4" fill="#f0fdfa" opacity="0"><animate attributeName="cy" values="86;64" dur="2.6s" begin=".7s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;.9;0" keyTimes="0;.25;1" dur="2.6s" begin=".7s" repeatCount="indefinite"/></circle>
<circle cx="70" cy="82" r="1.9" fill="#f0fdfa" opacity="0"><animate attributeName="cy" values="84;64" dur="2.4s" begin="1.4s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;.85;0" keyTimes="0;.25;1" dur="2.4s" begin="1.4s" repeatCount="indefinite"/></circle>
</g>
<ellipse cx="60" cy="57" rx="28" ry="7" fill="none" stroke="url(#ddRim)" stroke-width="6"/>
<ellipse cx="60" cy="57" rx="28" ry="7" fill="#150c03" opacity=".38"/>
<path d="M54 49 c-7 -9 5 -13 0 -21" fill="none" stroke="#ffe6b8" stroke-width="3" stroke-linecap="round" opacity="0"><animate attributeName="opacity" values="0;.8;0" dur="3.2s" repeatCount="indefinite"/><animateTransform attributeName="transform" type="translate" values="0 8;0 -12" dur="3.2s" repeatCount="indefinite"/></path>
<path d="M67 47 c7 -10 -5 -14 1 -22" fill="none" stroke="#fff2d6" stroke-width="2.4" stroke-linecap="round" opacity="0"><animate attributeName="opacity" values="0;.65;0" dur="3.7s" begin="1.2s" repeatCount="indefinite"/><animateTransform attributeName="transform" type="translate" values="0 8;0 -14" dur="3.7s" begin="1.2s" repeatCount="indefinite"/></path>
</g></svg></div>`,
            2: `<div class="gi gi-evz"><svg viewBox="0 0 120 120" aria-hidden="true">
<defs>
<radialGradient id="evHalo" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#c4b5fd" stop-opacity=".85"/><stop offset="55%" stop-color="#7c3aed" stop-opacity=".3"/><stop offset="100%" stop-color="#7c3aed" stop-opacity="0"/></radialGradient>
<radialGradient id="evCore" cx="38%" cy="34%" r="72%"><stop offset="0%" stop-color="#ffffff"/><stop offset="38%" stop-color="#ddd6fe"/><stop offset="100%" stop-color="#6d28d9"/></radialGradient>
<linearGradient id="evRing" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#c4b5fd"/><stop offset="50%" stop-color="#38bdf8" stop-opacity=".7"/><stop offset="100%" stop-color="#34d399"/></linearGradient>
<filter id="evBlur" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="3"/></filter>
</defs>
<g transform="translate(60 60)"><g><animateTransform attributeName="transform" type="scale" values="1;1.14;1" dur="3.2s" repeatCount="indefinite"/><circle r="40" fill="url(#evHalo)"/></g></g>
<g><animateTransform attributeName="transform" type="rotate" from="0 60 60" to="360 60 60" dur="7s" repeatCount="indefinite"/>
<ellipse cx="60" cy="60" rx="44" ry="16" fill="none" stroke="url(#evRing)" stroke-width="2.4" opacity=".95"/>
<g transform="translate(104 60)"><circle r="6" fill="#a78bfa" opacity=".85" filter="url(#evBlur)"/><circle r="3.8" fill="#f5f3ff" opacity="0"><animate attributeName="opacity" values="1;.55;1" dur="1.6s" repeatCount="indefinite"/></circle></g>
</g>
<g transform="rotate(60 60 60)"><g><animateTransform attributeName="transform" type="rotate" from="0 60 60" to="-360 60 60" dur="9s" repeatCount="indefinite"/>
<ellipse cx="60" cy="60" rx="44" ry="16" fill="none" stroke="url(#evRing)" stroke-width="2.4" opacity=".8"/>
<g transform="translate(104 60)"><circle r="6" fill="#38bdf8" opacity=".85" filter="url(#evBlur)"/><circle r="3.8" fill="#e0f2fe" opacity="0"><animate attributeName="opacity" values="1;.55;1" dur="1.9s" repeatCount="indefinite"/></circle></g>
</g></g>
<g transform="rotate(120 60 60)"><g><animateTransform attributeName="transform" type="rotate" from="0 60 60" to="360 60 60" dur="11s" repeatCount="indefinite"/>
<ellipse cx="60" cy="60" rx="44" ry="16" fill="none" stroke="url(#evRing)" stroke-width="2.4" opacity=".7"/>
<g transform="translate(104 60)"><circle r="6" fill="#34d399" opacity=".85" filter="url(#evBlur)"/><circle r="3.8" fill="#ecfdf5" opacity="0"><animate attributeName="opacity" values="1;.55;1" dur="2.2s" repeatCount="indefinite"/></circle></g>
</g></g>
<circle cx="60" cy="60" r="10" fill="url(#evCore)"/>
<circle cx="60" cy="60" r="10" fill="none" stroke="#ede9fe" stroke-width="1.2" opacity=".75"><animate attributeName="r" values="10;15;10" dur="2.6s" repeatCount="indefinite"/><animate attributeName="opacity" values=".75;0;.75" dur="2.6s" repeatCount="indefinite"/></circle>
</svg></div>`,
            3: `<div class="gi gi-phase"><svg viewBox="0 0 120 120" aria-hidden="true">
<defs>
<linearGradient id="ptGlass" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#ffffff" stop-opacity=".34"/><stop offset="46%" stop-color="#ffffff" stop-opacity=".05"/><stop offset="100%" stop-color="#ffffff" stop-opacity=".22"/></linearGradient>
<linearGradient id="ptOil" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fef3c7"/><stop offset="45%" stop-color="#fbbf24"/><stop offset="100%" stop-color="#b45309"/></linearGradient>
<linearGradient id="ptWater" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#7dd3fc"/><stop offset="45%" stop-color="#3b82f6"/><stop offset="100%" stop-color="#1e3a8a"/></linearGradient>
<clipPath id="ptClip"><path d="M41 27 H79 V74 A19 19 0 0 1 41 74 Z"/></clipPath>
<filter id="ptBlur" x="-90%" y="-90%" width="280%" height="280%"><feGaussianBlur stdDeviation="3"/></filter>
</defs>
<g transform="translate(60 62) scale(1.18) translate(-60 -62)">
<g clip-path="url(#ptClip)">
<rect x="39" y="27" width="42" height="74" fill="url(#ptGlass)"/>
<rect x="39" y="38" width="42" height="21" fill="url(#ptOil)"/>
<rect x="39" y="58" width="42" height="48" fill="url(#ptWater)"/>
<ellipse cx="60" cy="58.6" rx="20" ry="3.2" fill="#fef9c3" opacity=".5"/>
<circle cx="50" cy="92" r="2.8" fill="#e0f2fe" opacity="0"><animate attributeName="cy" values="94;60" dur="3s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;.9;0" keyTimes="0;.25;1" dur="3s" repeatCount="indefinite"/></circle>
<circle cx="69" cy="94" r="2.2" fill="#e0f2fe" opacity="0"><animate attributeName="cy" values="96;62" dur="3.4s" begin="1.2s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;.85;0" keyTimes="0;.25;1" dur="3.4s" begin="1.2s" repeatCount="indefinite"/></circle>
<g><animateTransform attributeName="transform" type="translate" values="0 20; 0 -19; 0 20" dur="4.6s" repeatCount="indefinite"/>
<circle cx="60" cy="63.5" r="3" fill="#fb7185" opacity=".26"/>
<circle cx="60" cy="56.5" r="2.6" fill="#fb7185" opacity=".18"/>
<circle cx="60" cy="58" r="10.5" fill="#f43f5e" opacity=".45" filter="url(#ptBlur)"/>
<circle cx="60" cy="58" r="5.6" fill="#f43f5e"/>
<circle cx="58" cy="55.8" r="1.8" fill="#fff1f2" opacity=".95"/>
<circle cx="67.2" cy="54.4" r="2.5" fill="#fda4af"/>
<circle cx="53.2" cy="61.6" r="2.3" fill="#fda4af"/>
</g>
</g>
<path d="M41 27 H79 V74 A19 19 0 0 1 41 74 Z" fill="none" stroke="rgba(255,255,255,.85)" stroke-width="2"/>
<ellipse cx="60" cy="27" rx="19" ry="3.4" fill="none" stroke="rgba(255,255,255,.85)" stroke-width="2"/>
<path d="M45.5 33 v38" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" opacity=".28"/>
</g></svg></div>`,
            7: `<div class="gi gi-chemv1"><svg viewBox="0 0 120 120" aria-hidden="true">
<defs>
<radialGradient id="ctRed" cx="35%" cy="28%" r="80%"><stop offset="0%" stop-color="#ff9aa2"/><stop offset="55%" stop-color="#ff4655"/><stop offset="100%" stop-color="#8c1220"/></radialGradient>
<radialGradient id="ctBlue" cx="35%" cy="28%" r="80%"><stop offset="0%" stop-color="#a8d8ff"/><stop offset="55%" stop-color="#3aa0ff"/><stop offset="100%" stop-color="#123a63"/></radialGradient>
<radialGradient id="ctPurple" cx="35%" cy="28%" r="80%"><stop offset="0%" stop-color="#e9d5ff"/><stop offset="55%" stop-color="#a855f7"/><stop offset="100%" stop-color="#4c1d95"/></radialGradient>
<radialGradient id="ctGlowR" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#ff4655" stop-opacity=".75"/><stop offset="100%" stop-color="#ff4655" stop-opacity="0"/></radialGradient>
<radialGradient id="ctGlowB" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#3aa0ff" stop-opacity=".75"/><stop offset="100%" stop-color="#3aa0ff" stop-opacity="0"/></radialGradient>
</defs>
<circle cx="33" cy="60" r="28" fill="url(#ctGlowR)"><animate attributeName="opacity" values=".45;1;.45" dur="3.6s" repeatCount="indefinite"/></circle>
<circle cx="87" cy="60" r="28" fill="url(#ctGlowB)"><animate attributeName="opacity" values="1;.45;1" dur="3.6s" repeatCount="indefinite"/></circle>
<path d="M60.0 15.0 L72.1 22.0 L72.1 36.0 L60.0 43.0 L47.9 36.0 L47.9 22.0 Z" fill="url(#ctPurple)" stroke="rgba(255,255,255,.35)" stroke-width="1.2"/>
<path d="M86.8 30.5 L98.9 37.5 L98.9 51.5 L86.8 58.5 L74.7 51.5 L74.7 37.5 Z" fill="url(#ctBlue)" stroke="rgba(255,255,255,.35)" stroke-width="1.2"/>
<path d="M86.8 61.5 L98.9 68.5 L98.9 82.5 L86.8 89.5 L74.7 82.5 L74.7 68.5 Z" fill="url(#ctBlue)" stroke="rgba(255,255,255,.35)" stroke-width="1.2"/>
<path d="M60.0 77.0 L72.1 84.0 L72.1 98.0 L60.0 105.0 L47.9 98.0 L47.9 84.0 Z" fill="url(#ctPurple)" stroke="rgba(255,255,255,.35)" stroke-width="1.2"/>
<path d="M33.2 61.5 L45.3 68.5 L45.3 82.5 L33.2 89.5 L21.1 82.5 L21.1 68.5 Z" fill="url(#ctRed)" stroke="rgba(255,255,255,.35)" stroke-width="1.2"/>
<path d="M33.2 30.5 L45.3 37.5 L45.3 51.5 L33.2 58.5 L21.1 51.5 L21.1 37.5 Z" fill="url(#ctRed)" stroke="rgba(255,255,255,.35)" stroke-width="1.2"/>
<path d="M60.0 46.0 L72.1 53.0 L72.1 67.0 L60.0 74.0 L47.9 67.0 L47.9 53.0 Z" fill="url(#ctRed)"><animate attributeName="opacity" values="1;0;0;1" keyTimes="0;.3;.7;1" dur="3.6s" repeatCount="indefinite"/></path>
<path d="M60.0 46.0 L72.1 53.0 L72.1 67.0 L60.0 74.0 L47.9 67.0 L47.9 53.0 Z" fill="url(#ctBlue)"><animate attributeName="opacity" values="0;0;1;0" keyTimes="0;.3;.7;1" dur="3.6s" repeatCount="indefinite"/></path>
<path d="M60.0 46.0 L72.1 53.0 L72.1 67.0 L60.0 74.0 L47.9 67.0 L47.9 53.0 Z" fill="none" stroke="rgba(255,255,255,.6)" stroke-width="1.4"/>
<circle cx="56" cy="55" r="2.6" fill="#ffffff" opacity=".35"/>
</svg></div>`,
            9: `<div class="gi gi-turtle"><svg viewBox="0 0 120 120" aria-hidden="true">
<defs>
<linearGradient id="ttGlass" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#ffffff" stop-opacity=".38"/><stop offset="45%" stop-color="#ffffff" stop-opacity=".06"/><stop offset="100%" stop-color="#ffffff" stop-opacity=".26"/></linearGradient>
<linearGradient id="ttLiquid" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#7dd3fc"/><stop offset="55%" stop-color="#22d3ee"/><stop offset="100%" stop-color="#0e7490"/></linearGradient>
<linearGradient id="ttShell" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#86efac"/><stop offset="55%" stop-color="#22c55e"/><stop offset="100%" stop-color="#15803d"/></linearGradient>
<linearGradient id="ttSkin" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#bbf7d0"/><stop offset="100%" stop-color="#4ade80"/></linearGradient>
<clipPath id="ttClip"><path d="M24 34 H60 V86 Q60 92 54 92 H30 Q24 92 24 86 Z"/></clipPath>
<filter id="ttBlur" x="-90%" y="-90%" width="280%" height="280%"><feGaussianBlur stdDeviation="2.8"/></filter>
</defs>
<g clip-path="url(#ttClip)">
<rect x="22" y="34" width="40" height="60" fill="url(#ttGlass)"/>
<rect x="22" y="58" width="40" height="36" fill="url(#ttLiquid)"/>
<ellipse cx="42" cy="58.4" rx="18" ry="3" fill="#cffafe" opacity=".55"/>
<circle cx="34" cy="86" r="2.6" fill="#ecfeff" opacity="0"><animate attributeName="cy" values="88;60" dur="2.8s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;.9;0" keyTimes="0;.28;1" dur="2.8s" repeatCount="indefinite"/></circle>
<circle cx="50" cy="88" r="2" fill="#ecfeff" opacity="0"><animate attributeName="cy" values="90;62" dur="3.2s" begin="1.1s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;.85;0" keyTimes="0;.28;1" dur="3.2s" begin="1.1s" repeatCount="indefinite"/></circle>
<g transform="translate(42 74)"><g><animateTransform attributeName="transform" type="scale" values="1;1.13;1" dur="2.6s" repeatCount="indefinite"/>
<path d="M-3.6 -6 a4.6 4.6 0 1 1 5.6 4.4 l-2.0 .8 v2.4" fill="none" stroke="#fde68a" stroke-width="4.4" stroke-linecap="round" opacity=".55" filter="url(#ttBlur)"/>
<path d="M-3.6 -6 a4.6 4.6 0 1 1 5.6 4.4 l-2.0 .8 v2.4" fill="none" stroke="#fef3c7" stroke-width="3.2" stroke-linecap="round"/>
<circle cx="0" cy="7.4" r="2.2" fill="#fef3c7"/>
<circle cx="-3.6" cy="-6" r="2" fill="#fbbf24"/>
<circle cx="1.6" cy="4.4" r="1.7" fill="#f59e0b"/>
</g></g>
</g>
<path d="M24 34 H60 V86 Q60 92 54 92 H30 Q24 92 24 86 Z" fill="none" stroke="rgba(255,255,255,.85)" stroke-width="2.2"/>
<ellipse cx="42" cy="34" rx="18" ry="3.4" fill="none" stroke="rgba(255,255,255,.85)" stroke-width="2.2"/>
<path d="M29.5 40 v40" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" opacity=".3"/>
<g><g><animateTransform attributeName="transform" type="translate" values="0 0; 0 -3.4; 0 0" dur="2.6s" repeatCount="indefinite"/>
<path d="M74 90 l-7 4 l8 .6 z" fill="#15803d"/>
<ellipse cx="73" cy="88.5" rx="4.4" ry="2.6" fill="url(#ttSkin)"/>
<ellipse cx="101" cy="88.5" rx="4.4" ry="2.6" fill="url(#ttSkin)"/>
<ellipse cx="88" cy="84" rx="16" ry="11" fill="url(#ttShell)"/>
<ellipse cx="88" cy="84" rx="16" ry="11" fill="none" stroke="#166534" stroke-width="1.2" opacity=".75"/>
<path d="M80.5 78.5 l7.5 -4.6 l7.5 4.6 l-7.5 4.6 z" fill="#166534" opacity=".3"/>
<path d="M88 73.9 v20.2 M72.4 84 h31.2" stroke="#166534" stroke-width="1" opacity=".28"/>
<circle cx="106" cy="78.5" r="5.4" fill="url(#ttSkin)"/>
<circle cx="108.2" cy="77.2" r="1.5" fill="#0f172a"/>
</g></g>
</svg></div>`,
            10: `<div class="gi gi-zombie"><svg viewBox="0 0 120 120" aria-hidden="true">
<defs>
<linearGradient id="zwH" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#f1f5f9"/><stop offset="100%" stop-color="#94a3b8"/></linearGradient>
<linearGradient id="zwC" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#64748b"/><stop offset="100%" stop-color="#334155"/></linearGradient>
<linearGradient id="zwO" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fca5a5"/><stop offset="100%" stop-color="#dc2626"/></linearGradient>
<linearGradient id="zwNa" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#d8b4fe"/><stop offset="100%" stop-color="#7c3aed"/></linearGradient>
<linearGradient id="zwMg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#86efac"/><stop offset="100%" stop-color="#16a34a"/></linearGradient>
<linearGradient id="zwCl" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#a7f3d0"/><stop offset="100%" stop-color="#0d9488"/></linearGradient>
<radialGradient id="zwHaze" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#4ade80" stop-opacity=".4"/><stop offset="100%" stop-color="#4ade80" stop-opacity="0"/></radialGradient>
<filter id="zwBlur" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="2.4"/></filter>
</defs>
<circle cx="74" cy="34" r="30" fill="url(#zwHaze)"/>
<g transform="translate(44 33) scale(.85)"><g opacity=".85"><animateTransform attributeName="transform" type="translate" values="0 0; 1.6 -1.6; 0 0" dur="3.4s" repeatCount="indefinite"/>
<rect x="-5" y="20" width="4" height="9" rx="2" fill="#14532d"/><rect x="1" y="20" width="4" height="9" rx="2" fill="#14532d"/>
<rect x="4" y="12" width="12" height="3.4" rx="1.7" fill="#14532d"/><rect x="4" y="7" width="14" height="3.4" rx="1.7" fill="#14532d"/>
<rect x="-6" y="5" width="12" height="16" rx="4" fill="#166534"/>
<circle cx="0" cy="0" r="6.4" fill="#166534"/><circle cx="2.4" cy="-1.6" r="1.4" fill="#bbf7d0"/>
</g></g>
<g transform="translate(76 28)"><g><animateTransform attributeName="transform" type="translate" values="0 0; 2 -2.4; 0 0" dur="2.6s" repeatCount="indefinite"/>
<rect x="-5.5" y="20" width="4.4" height="10" rx="2.2" fill="#14532d"/><rect x="1.1" y="20" width="4.4" height="10" rx="2.2" fill="#14532d"/>
<rect x="4.5" y="12.5" width="14" height="3.8" rx="1.9" fill="#14532d"/><rect x="4.5" y="6.8" width="16" height="3.8" rx="1.9" fill="#14532d"/>
<rect x="-6.8" y="4.6" width="13.6" height="17" rx="4.4" fill="#166534"/>
<circle cx="0" cy="-1" r="7" fill="#166534"/><circle cx="2.6" cy="-2.8" r="1.6" fill="#bbf7d0"/>
</g></g>
<g>
<g><rect x="12" y="58" width="30" height="17" rx="3" fill="url(#zwH)" stroke="#0b0f19" stroke-width="1.4"/><text x="27" y="70.5" text-anchor="middle" font-family="Rajdhani,system-ui,sans-serif" font-size="11" font-weight="700" fill="#0f172a">H</text><animate attributeName="opacity" values="1;.72;1" dur="3s" repeatCount="indefinite"/></g>
<g><rect x="45" y="58" width="30" height="17" rx="3" fill="url(#zwO)" stroke="#0b0f19" stroke-width="1.4"/><text x="60" y="70.5" text-anchor="middle" font-family="Rajdhani,system-ui,sans-serif" font-size="11" font-weight="700" fill="#ffffff">O</text><animate attributeName="opacity" values="1;.72;1" dur="3s" begin=".5s" repeatCount="indefinite"/></g>
<g><rect x="78" y="58" width="30" height="17" rx="3" fill="url(#zwNa)" stroke="#0b0f19" stroke-width="1.4"/><text x="93" y="70.5" text-anchor="middle" font-family="Rajdhani,system-ui,sans-serif" font-size="10" font-weight="700" fill="#ffffff">Na</text><animate attributeName="opacity" values="1;.72;1" dur="3s" begin="1s" repeatCount="indefinite"/></g>
<g><rect x="12" y="77" width="30" height="17" rx="3" fill="url(#zwC)" stroke="#0b0f19" stroke-width="1.4"/><text x="27" y="89.5" text-anchor="middle" font-family="Rajdhani,system-ui,sans-serif" font-size="11" font-weight="700" fill="#e2e8f0">C</text><animate attributeName="opacity" values="1;.72;1" dur="3s" begin="1.5s" repeatCount="indefinite"/></g>
<g><rect x="45" y="77" width="30" height="17" rx="3" fill="url(#zwMg)" stroke="#0b0f19" stroke-width="1.4"/><text x="60" y="89.5" text-anchor="middle" font-family="Rajdhani,system-ui,sans-serif" font-size="10" font-weight="700" fill="#ffffff">Mg</text><animate attributeName="opacity" values="1;.72;1" dur="3s" begin="2s" repeatCount="indefinite"/></g>
<g><rect x="78" y="77" width="30" height="17" rx="3" fill="url(#zwCl)" stroke="#0b0f19" stroke-width="1.4"/><text x="93" y="89.5" text-anchor="middle" font-family="Rajdhani,system-ui,sans-serif" font-size="10" font-weight="700" fill="#ffffff">Cl</text><animate attributeName="opacity" values="1;.72;1" dur="3s" begin="2.5s" repeatCount="indefinite"/></g>
</g>
<ellipse cx="60" cy="96" rx="46" ry="5" fill="#000000" opacity=".25" filter="url(#zwBlur)"/>
</svg></div>`,
            11: `<div class="gi gi-chemv2"><svg viewBox="0 0 120 120" aria-hidden="true">
<defs>
<radialGradient id="hjRed" cx="34%" cy="30%" r="72%"><stop offset="0%" stop-color="#ffe0e4"/><stop offset="38%" stop-color="#ff4655"/><stop offset="100%" stop-color="#5c0f19"/></radialGradient>
<radialGradient id="hjBlue" cx="34%" cy="30%" r="72%"><stop offset="0%" stop-color="#e0f2ff"/><stop offset="38%" stop-color="#3aa0ff"/><stop offset="100%" stop-color="#0d2c4d"/></radialGradient>
<radialGradient id="hjGlowR" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#ff4655" stop-opacity=".85"/><stop offset="62%" stop-color="#ff4655" stop-opacity=".22"/><stop offset="100%" stop-color="#ff4655" stop-opacity="0"/></radialGradient>
<radialGradient id="hjGlowB" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#3aa0ff" stop-opacity=".85"/><stop offset="62%" stop-color="#3aa0ff" stop-opacity=".22"/><stop offset="100%" stop-color="#3aa0ff" stop-opacity="0"/></radialGradient>
<linearGradient id="hjArc" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#3aa0ff" stop-opacity=".12"/><stop offset="50%" stop-color="#a5f3fc" stop-opacity=".6"/><stop offset="100%" stop-color="#ff4655" stop-opacity=".12"/></linearGradient>
<filter id="hjBlur" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="3.4"/></filter>
</defs>
<g transform="translate(32 70)"><g><animateTransform attributeName="transform" type="scale" values="1;1.16;1" dur="2.4s" repeatCount="indefinite"/><circle r="30" fill="url(#hjGlowR)"/></g></g>
<g transform="translate(88 70)"><g><animateTransform attributeName="transform" type="scale" values="1.16;1;1.16" dur="2.4s" repeatCount="indefinite"/><circle r="30" fill="url(#hjGlowB)"/></g></g>
<path d="M46 66 Q60 26 74 66" fill="none" stroke="url(#hjArc)" stroke-width="2"/>
<circle cx="32" cy="70" r="15" fill="url(#hjRed)"/>
<circle cx="88" cy="70" r="15" fill="url(#hjBlue)"/>
<circle cx="27" cy="63.5" r="4" fill="#ffffff" opacity=".5"/>
<circle cx="83" cy="63.5" r="4" fill="#ffffff" opacity=".5"/>
<circle cx="32" cy="70" r="15" fill="none" stroke="#ffd0d5" stroke-width="1.4" opacity=".5"><animate attributeName="r" values="15;19.5;15" dur="2.4s" repeatCount="indefinite"/><animate attributeName="opacity" values=".5;0;.5" dur="2.4s" repeatCount="indefinite"/></circle>
<circle cx="88" cy="70" r="15" fill="none" stroke="#d8ecff" stroke-width="1.4" opacity=".5"><animate attributeName="r" values="19.5;15;19.5" dur="2.4s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;.5;0" dur="2.4s" repeatCount="indefinite"/></circle>
<circle r="3.4" fill="#67e8f9" opacity=".3" filter="url(#hjBlur)"><animateMotion dur="2.4s" begin="-0.18s" repeatCount="indefinite" path="M88 70 Q60 30 32 70"/></circle>
<circle r="3" fill="#a5f3fc" opacity=".55"><animateMotion dur="2.4s" begin="-0.09s" repeatCount="indefinite" path="M88 70 Q60 30 32 70"/></circle>
<circle r="4.8" fill="#67e8f9" opacity=".9" filter="url(#hjBlur)"><animateMotion dur="2.4s" repeatCount="indefinite" path="M88 70 Q60 30 32 70"/></circle>
<circle r="3.2" fill="#f0fdff"><animateMotion dur="2.4s" repeatCount="indefinite" path="M88 70 Q60 30 32 70"/></circle>
<circle cx="32" cy="70" r="15" fill="none" stroke="#a5f3fc" stroke-width="2.4" opacity="0"><animate attributeName="opacity" values="0;0;.95;0;0" keyTimes="0;.86;.92;1;1" dur="2.4s" repeatCount="indefinite"/><animate attributeName="r" values="15;15;26;30;30" keyTimes="0;.86;.92;1;1" dur="2.4s" repeatCount="indefinite"/></circle>
</svg></div>`,
            12: `<div class="gi gi-lunhui"><svg viewBox="0 0 120 120" aria-hidden="true">
<defs>
<radialGradient id="lhGlow" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#a855f7" stop-opacity=".75"/><stop offset="60%" stop-color="#7b2ff7" stop-opacity=".28"/><stop offset="100%" stop-color="#7b2ff7" stop-opacity="0"/></radialGradient>
<linearGradient id="lhS0" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#8b31ff"/><stop offset="100%" stop-color="#5a12c9"/></linearGradient>
<linearGradient id="lhS1" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#c1121f"/><stop offset="100%" stop-color="#7d0a14"/></linearGradient>
<linearGradient id="lhS2" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#b06bff"/><stop offset="100%" stop-color="#6b21a8"/></linearGradient>
<linearGradient id="lhS3" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ff4d5e"/><stop offset="100%" stop-color="#8c1020"/></linearGradient>
<radialGradient id="lhHub" cx="38%" cy="32%" r="72%"><stop offset="0%" stop-color="#fff6d8"/><stop offset="45%" stop-color="#ffd166"/><stop offset="100%" stop-color="#8a5a12"/></radialGradient>
<linearGradient id="lhRing" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ffd166"/><stop offset="50%" stop-color="#8b5cf6"/><stop offset="100%" stop-color="#ffd166"/></linearGradient>
<filter id="lhBlur" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="3"/></filter>
</defs>
<g transform="translate(60 62)"><g><animateTransform attributeName="transform" type="scale" values="1;1.12;1" dur="3.4s" repeatCount="indefinite"/><circle r="44" fill="url(#lhGlow)"/></g></g>
<g><animateTransform attributeName="transform" type="rotate" from="0 60 62" to="360 60 62" dur="16s" repeatCount="indefinite"/>
<path d="M60.0 62.0 L60.0 24.0 A38.0 38.0 0 0 1 86.9 35.1 Z" fill="url(#lhS0)" stroke="rgba(255,215,120,.35)" stroke-width="0.8"/>
<path d="M60.0 62.0 L86.9 35.1 A38.0 38.0 0 0 1 98.0 62.0 Z" fill="url(#lhS1)" stroke="rgba(255,215,120,.35)" stroke-width="0.8"/>
<path d="M60.0 62.0 L98.0 62.0 A38.0 38.0 0 0 1 86.9 88.9 Z" fill="url(#lhS2)" stroke="rgba(255,215,120,.35)" stroke-width="0.8"/>
<path d="M60.0 62.0 L86.9 88.9 A38.0 38.0 0 0 1 60.0 100.0 Z" fill="url(#lhS3)" stroke="rgba(255,215,120,.35)" stroke-width="0.8"/>
<path d="M60.0 62.0 L60.0 100.0 A38.0 38.0 0 0 1 33.1 88.9 Z" fill="url(#lhS0)" stroke="rgba(255,215,120,.35)" stroke-width="0.8"/>
<path d="M60.0 62.0 L33.1 88.9 A38.0 38.0 0 0 1 22.0 62.0 Z" fill="url(#lhS1)" stroke="rgba(255,215,120,.35)" stroke-width="0.8"/>
<path d="M60.0 62.0 L22.0 62.0 A38.0 38.0 0 0 1 33.1 35.1 Z" fill="url(#lhS2)" stroke="rgba(255,215,120,.35)" stroke-width="0.8"/>
<path d="M60.0 62.0 L33.1 35.1 A38.0 38.0 0 0 1 60.0 24.0 Z" fill="url(#lhS3)" stroke="rgba(255,215,120,.35)" stroke-width="0.8"/>
<circle cx="60" cy="62" r="38" fill="none" stroke="url(#lhRing)" stroke-width="2.4" opacity=".9"/>
<rect x="59.20" y="18.50" width="1.6" height="5" rx="0.8" fill="#ffd166" opacity=".8" transform="rotate(-90 60.0 62.0)"/>
<rect x="59.20" y="18.50" width="1.6" height="5" rx="0.8" fill="#ffd166" opacity=".8" transform="rotate(-45 60.0 62.0)"/>
<rect x="59.20" y="18.50" width="1.6" height="5" rx="0.8" fill="#ffd166" opacity=".8" transform="rotate(0 60.0 62.0)"/>
<rect x="59.20" y="18.50" width="1.6" height="5" rx="0.8" fill="#ffd166" opacity=".8" transform="rotate(45 60.0 62.0)"/>
<rect x="59.20" y="18.50" width="1.6" height="5" rx="0.8" fill="#ffd166" opacity=".8" transform="rotate(90 60.0 62.0)"/>
<rect x="59.20" y="18.50" width="1.6" height="5" rx="0.8" fill="#ffd166" opacity=".8" transform="rotate(135 60.0 62.0)"/>
<rect x="59.20" y="18.50" width="1.6" height="5" rx="0.8" fill="#ffd166" opacity=".8" transform="rotate(180 60.0 62.0)"/>
<rect x="59.20" y="18.50" width="1.6" height="5" rx="0.8" fill="#ffd166" opacity=".8" transform="rotate(225 60.0 62.0)"/>
</g>
<circle cx="60" cy="62" r="10" fill="url(#lhHub)"/>
<circle cx="60" cy="62" r="10" fill="none" stroke="#5a12c9" stroke-width="1.4"/>
<path d="M60 10 l8.5 14 h-17 z" fill="#ffd166" stroke="#8a5a12" stroke-width="1"/>
<circle cx="26" cy="34" r="2.4" fill="#e01e37" opacity="0"><animate attributeName="opacity" values="0;.95;0" dur="2.2s" repeatCount="indefinite"/><animateTransform attributeName="transform" type="translate" values="0 0;-7 -9" dur="2.2s" repeatCount="indefinite"/></circle>
<circle cx="96" cy="88" r="2.2" fill="#a855f7" opacity="0"><animate attributeName="opacity" values="0;.9;0" dur="2.6s" begin=".9s" repeatCount="indefinite"/><animateTransform attributeName="transform" type="translate" values="0 0;7 9" dur="2.6s" begin=".9s" repeatCount="indefinite"/></circle>
<circle cx="98" cy="32" r="1.8" fill="#ffd166" opacity="0"><animate attributeName="opacity" values="0;.85;0" dur="3s" begin="1.6s" repeatCount="indefinite"/><animateTransform attributeName="transform" type="translate" values="0 0;6 -8" dur="3s" begin="1.6s" repeatCount="indefinite"/></circle>
</svg></div>`,
            /* —— 四款重构完成的游戏：原创 SVG 图标（碳链 / 对决 / 跃迁 / 竞技场）—— */
            4: `<div class="gi gi-chaincraft"><svg viewBox="0 0 120 120" aria-hidden="true">
<defs>
<linearGradient id="ccBond" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#7dd3fc"/><stop offset="50%" stop-color="#a78bfa"/><stop offset="100%" stop-color="#f0abfc"/></linearGradient>
<radialGradient id="ccC" cx="35%" cy="30%" r="75%"><stop offset="0%" stop-color="#f8fafc"/><stop offset="45%" stop-color="#94a3b8"/><stop offset="100%" stop-color="#334155"/></radialGradient>
<radialGradient id="ccOH" cx="35%" cy="30%" r="75%"><stop offset="0%" stop-color="#fff"/><stop offset="45%" stop-color="#f87171"/><stop offset="100%" stop-color="#7f1d1d"/></radialGradient>
<radialGradient id="ccGlow" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#a78bfa" stop-opacity=".5"/><stop offset="100%" stop-color="#a78bfa" stop-opacity="0"/></radialGradient>
</defs>
<ellipse cx="60" cy="60" rx="48" ry="42" fill="url(#ccGlow)"/>
<path id="ccPath" d="M22 78 L42 44 L62 78 L82 44 L98 70" fill="none" stroke="url(#ccBond)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
<g fill="url(#ccC)"><circle cx="22" cy="78" r="7"/><circle cx="42" cy="44" r="7"/><circle cx="62" cy="78" r="7"/><circle cx="82" cy="44" r="7"/></g>
<circle cx="99" cy="71" r="10" fill="url(#ccOH)"/>
<text x="99" y="75" text-anchor="middle" font-size="8.5" font-weight="700" fill="#fff" font-family="ui-monospace,monospace">OH</text>
<circle r="3.6" fill="#e0f2fe"><animateMotion dur="2.8s" repeatCount="indefinite" rotate="auto"><mpath href="#ccPath"/></animateMotion></circle>
</svg></div>`,
            5: `<div class="gi gi-duel"><svg viewBox="0 0 120 120" aria-hidden="true">
<defs>
<radialGradient id="dlR" cx="35%" cy="30%" r="75%"><stop offset="0%" stop-color="#fecaca"/><stop offset="45%" stop-color="#ef4444"/><stop offset="100%" stop-color="#7f1d1d"/></radialGradient>
<radialGradient id="dlB" cx="35%" cy="30%" r="75%"><stop offset="0%" stop-color="#bfdbfe"/><stop offset="45%" stop-color="#3b82f6"/><stop offset="100%" stop-color="#1e3a8a"/></radialGradient>
<linearGradient id="dlZap" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fef9c3"/><stop offset="55%" stop-color="#fbbf24"/><stop offset="100%" stop-color="#f59e0b"/></linearGradient>
<radialGradient id="dlGlow" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#fbbf24" stop-opacity=".5"/><stop offset="100%" stop-color="#fbbf24" stop-opacity="0"/></radialGradient>
</defs>
<ellipse cx="60" cy="62" rx="48" ry="40" fill="url(#dlGlow)"><animate attributeName="rx" values="42;50;42" dur="2.6s" repeatCount="indefinite"/></ellipse>
<circle cx="30" cy="64" r="16" fill="url(#dlR)"><animate attributeName="r" values="16;17.6;16" dur="2.2s" repeatCount="indefinite"/></circle>
<circle cx="90" cy="64" r="16" fill="url(#dlB)"><animate attributeName="r" values="16;17.6;16" dur="2.2s" begin="1.1s" repeatCount="indefinite"/></circle>
<path d="M66 30 L46 63 h12 l-5 27 21-33H62 Z" fill="url(#dlZap)" stroke="#fffbeb" stroke-width="1.2" stroke-linejoin="round"><animate attributeName="opacity" values=".62;1;.62" dur="1.7s" repeatCount="indefinite"/></path>
</svg></div>`,
            6: `<div class="gi gi-leap"><svg viewBox="0 0 120 120" aria-hidden="true">
<defs>
<linearGradient id="lpDie" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fde68a"/><stop offset="55%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#b45309"/></linearGradient>
<radialGradient id="lpGlow" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#fbbf24" stop-opacity=".48"/><stop offset="100%" stop-color="#fbbf24" stop-opacity="0"/></radialGradient>
</defs>
<ellipse cx="60" cy="60" rx="48" ry="42" fill="url(#lpGlow)"/>
<ellipse cx="60" cy="60" rx="45" ry="21" fill="none" stroke="#fcd34d" stroke-opacity=".6" stroke-width="2" stroke-dasharray="5 7"><animateTransform attributeName="transform" type="rotate" from="0 60 60" to="360 60 60" dur="9s" repeatCount="indefinite"/></ellipse>
<rect x="37" y="37" width="46" height="46" rx="12" fill="url(#lpDie)" stroke="#78350f" stroke-width="2"/>
<g fill="#3b1d05"><circle cx="48" cy="48" r="3.8"/><circle cx="72" cy="48" r="3.8"/><circle cx="60" cy="60" r="3.8"/><circle cx="48" cy="72" r="3.8"/><circle cx="72" cy="72" r="3.8"/></g>
<circle cx="17" cy="33" r="6" fill="#f87171"/><circle cx="103" cy="33" r="6" fill="#60a5fa"/>
<circle cx="17" cy="89" r="6" fill="#facc15"/><circle cx="103" cy="89" r="6" fill="#34d399"/>
</svg></div>`,
            8: `<div class="gi gi-arena"><svg viewBox="0 0 120 120" aria-hidden="true">
<defs>
<radialGradient id="arCore" cx="35%" cy="30%" r="75%"><stop offset="0%" stop-color="#fef9c3"/><stop offset="40%" stop-color="#facc15"/><stop offset="100%" stop-color="#a16207"/></radialGradient>
<radialGradient id="arGlow" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#22d3ee" stop-opacity=".42"/><stop offset="100%" stop-color="#22d3ee" stop-opacity="0"/></radialGradient>
</defs>
<ellipse cx="60" cy="60" rx="52" ry="46" fill="url(#arGlow)"/>
<circle cx="60" cy="60" r="43" fill="none" stroke="#22d3ee" stroke-opacity=".38" stroke-width="2" stroke-dasharray="4 8"><animateTransform attributeName="transform" type="rotate" from="0 60 60" to="360 60 60" dur="13s" repeatCount="indefinite"/></circle>
<g><animateTransform attributeName="transform" type="rotate" from="0 60 60" to="360 60 60" dur="5.2s" repeatCount="indefinite"/>
<circle cx="60" cy="17" r="6.5" fill="#f87171"/><circle cx="97" cy="77" r="6.5" fill="#60a5fa"/><circle cx="23" cy="77" r="6.5" fill="#a78bfa"/></g>
<g><animateTransform attributeName="transform" type="rotate" from="360 60 60" to="0 60 60" dur="8s" repeatCount="indefinite"/>
<circle cx="60" cy="30" r="4" fill="#34d399" opacity=".85"/></g>
<circle cx="60" cy="60" r="15" fill="url(#arCore)"/>
<circle cx="60" cy="60" r="15" fill="none" stroke="#78350f" stroke-opacity=".45" stroke-width="1.5"/>
</svg></div>`,
            14: `<div class="gi gi-duel-plus"><svg viewBox="0 0 120 120" aria-hidden="true">
<defs>
<radialGradient id="dpRed" cx="35%" cy="30%" r="75%"><stop offset="0%" stop-color="#ffd7c2"/><stop offset="45%" stop-color="#f97316"/><stop offset="100%" stop-color="#7c2d12"/></radialGradient>
<radialGradient id="dpBlue" cx="35%" cy="30%" r="75%"><stop offset="0%" stop-color="#d6f1ff"/><stop offset="45%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#0c4a6e"/></radialGradient>
<linearGradient id="dpSpark" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fffbe8"/><stop offset="45%" stop-color="#fde047"/><stop offset="100%" stop-color="#f59e0b"/></linearGradient>
<radialGradient id="dpFlash" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#fff8d6" stop-opacity=".95"/><stop offset="55%" stop-color="#fbbf24" stop-opacity=".45"/><stop offset="100%" stop-color="#fbbf24" stop-opacity="0"/></radialGradient>
</defs>
<circle cx="60" cy="60" r="52" fill="url(#dpFlash)" opacity=".55"><animate attributeName="opacity" values=".3;.8;.3" dur="1.1s" repeatCount="indefinite"/></circle>
<circle cx="60" cy="60" r="47" fill="none" stroke="#fbbf24" stroke-opacity=".30" stroke-width="1.6" stroke-dasharray="3 10"><animateTransform attributeName="transform" type="rotate" from="360 60 60" to="0 60 60" dur="18s" repeatCount="indefinite"/></circle>
<g><animateTransform attributeName="transform" type="translate" values="0 0;-7 0;0 0" dur="1.4s" repeatCount="indefinite"/>
<path d="M16 44 Q10 60 16 76" fill="none" stroke="#f97316" stroke-opacity=".55" stroke-width="2.4" stroke-linecap="round"/>
<circle cx="34" cy="60" r="20" fill="url(#dpRed)" stroke="#fdba74" stroke-width="1.6"/>
<path d="M25 53 L43 53 M25 60 L40 60 M25 67 L43 67" stroke="#7c2d12" stroke-width="2.8" stroke-linecap="round" opacity=".5"/>
</g>
<g><animateTransform attributeName="transform" type="translate" values="0 0;7 0;0 0" dur="1.4s" repeatCount="indefinite"/>
<path d="M104 44 Q110 60 104 76" fill="none" stroke="#38bdf8" stroke-opacity=".55" stroke-width="2.4" stroke-linecap="round"/>
<circle cx="86" cy="60" r="20" fill="url(#dpBlue)" stroke="#7dd3fc" stroke-width="1.6"/>
<path d="M77 53 L95 53 M80 60 L95 60 M77 67 L95 67" stroke="#0c4a6e" stroke-width="2.8" stroke-linecap="round" opacity=".5"/>
</g>
<path d="M62 24 L52 56 L61 56 L55 96 L74 52 L64 52 Z" fill="url(#dpSpark)" stroke="#fffbeb" stroke-width="1.4" stroke-linejoin="round"><animate attributeName="opacity" values=".7;1;.7" dur=".8s" repeatCount="indefinite"/></path>
<g stroke="#fde047" stroke-width="2" stroke-linecap="round" opacity=".85"><animate attributeName="opacity" values=".35;.95;.35" dur="1s" repeatCount="indefinite"/>
<path d="M60 6 L60 15"/><path d="M60 105 L60 114"/><path d="M14 60 L23 60"/><path d="M97 60 L106 60"/>
</g>
</svg></div>`,
            15: `<div class="gi gi-autochess"><svg viewBox="0 0 120 120" aria-hidden="true">
<defs>
<linearGradient id="acTileA" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#2b5464"/><stop offset="100%" stop-color="#11222a"/></linearGradient>
<linearGradient id="acTileB" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#3b7c91"/><stop offset="100%" stop-color="#1a3a46"/></linearGradient>
<radialGradient id="acGold" cx="34%" cy="28%" r="78%"><stop offset="0%" stop-color="#fff6d0"/><stop offset="46%" stop-color="#f0c04a"/><stop offset="100%" stop-color="#96600a"/></radialGradient>
<radialGradient id="acCyan" cx="34%" cy="28%" r="78%"><stop offset="0%" stop-color="#e8feff"/><stop offset="50%" stop-color="#22d3ee"/><stop offset="100%" stop-color="#0a6076"/></radialGradient>
<radialGradient id="acHalo" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#22d3ee" stop-opacity=".30"/><stop offset="100%" stop-color="#22d3ee" stop-opacity="0"/></radialGradient>
</defs>
<circle cx="60" cy="64" r="50" fill="url(#acHalo)"/>
<g transform="translate(60 64) rotate(45) scale(1.50 .80)" stroke="#63a7bd" stroke-opacity=".7" stroke-width="1.1">
<rect x="-31" y="-31" width="20" height="20" fill="url(#acTileA)"/><rect x="-11" y="-31" width="20" height="20" fill="url(#acTileB)"/><rect x="9" y="-31" width="20" height="20" fill="url(#acTileA)"/>
<rect x="-31" y="-11" width="20" height="20" fill="url(#acTileB)"/><rect x="-11" y="-11" width="20" height="20" fill="url(#acTileA)"/><rect x="9" y="-11" width="20" height="20" fill="url(#acTileB)"/>
<rect x="-31" y="9" width="20" height="20" fill="url(#acTileA)"/><rect x="-11" y="9" width="20" height="20" fill="url(#acTileB)"/><rect x="9" y="9" width="20" height="20" fill="url(#acTileA)"/>
<rect x="-11" y="-11" width="20" height="20" fill="none" stroke="#f0c04a" stroke-width="2.2" stroke-opacity=".95"/>
</g>
<circle cx="38" cy="52" r="8.5" fill="url(#acCyan)" stroke="#bff4fd" stroke-width="1.2"/>
<text x="38" y="55.5" text-anchor="middle" font-family="Rajdhani,system-ui" font-size="10" font-weight="700" fill="#06333e">O</text>
<circle cx="82" cy="52" r="8.5" fill="url(#acCyan)" stroke="#bff4fd" stroke-width="1.2"/>
<text x="82" y="55.5" text-anchor="middle" font-family="Rajdhani,system-ui" font-size="10" font-weight="700" fill="#06333e">H</text>
<circle cx="60" cy="64" r="9" fill="url(#acGold)" stroke="#fde68a" stroke-width="1.3"/>
<text x="60" y="67.5" text-anchor="middle" font-family="Rajdhani,system-ui" font-size="8.5" font-weight="800" fill="#3b2506">Cl</text>
<g><animateTransform attributeName="transform" type="translate" values="0 0;0 -3.5;0 0" dur="2s" repeatCount="indefinite"/>
<circle cx="60" cy="32" r="11" fill="url(#acGold)" stroke="#fffbe8" stroke-width="1.5"/>
<text x="60" y="36.5" text-anchor="middle" font-family="Rajdhani,system-ui" font-size="12.5" font-weight="800" fill="#3b2506">C</text>
</g>
<path d="M60 43 L60 55" stroke="#f0c04a" stroke-width="2.4" stroke-linecap="round" stroke-opacity=".8" stroke-dasharray="2 3"/>
<g stroke="#22d3ee" stroke-opacity=".55" stroke-width="1.7" fill="none" stroke-linecap="round"><path d="M17 27 L26 27 M17 27 L17 36"/><path d="M103 97 L94 97 M103 97 L103 88"/></g>
</svg></div>`,
            16: `<div class="gi gi-phigros"><svg viewBox="0 0 120 120" aria-hidden="true">
<defs>
<radialGradient id="pgGlow" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#22d3ee" stop-opacity=".26"/><stop offset="72%" stop-color="#6366f1" stop-opacity=".10"/><stop offset="100%" stop-color="#6366f1" stop-opacity="0"/></radialGradient>
<linearGradient id="pgLineA" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#22d3ee" stop-opacity="0"/><stop offset="30%" stop-color="#22d3ee" stop-opacity=".95"/><stop offset="70%" stop-color="#a78bfa" stop-opacity=".95"/><stop offset="100%" stop-color="#a78bfa" stop-opacity="0"/></linearGradient>
<linearGradient id="pgLineB" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#f472b6" stop-opacity="0"/><stop offset="45%" stop-color="#f472b6" stop-opacity=".85"/><stop offset="100%" stop-color="#fbbf24" stop-opacity="0"/></linearGradient>
<radialGradient id="pgTap" cx="34%" cy="28%" r="78%"><stop offset="0%" stop-color="#eafcff"/><stop offset="46%" stop-color="#5eead4"/><stop offset="100%" stop-color="#0e7490"/></radialGradient>
<radialGradient id="pgFlick" cx="34%" cy="28%" r="78%"><stop offset="0%" stop-color="#fff7e0"/><stop offset="50%" stop-color="#fbbf24"/><stop offset="100%" stop-color="#b45309"/></radialGradient>
</defs>
<circle cx="60" cy="60" r="52" fill="url(#pgGlow)"/>
<!-- 四条判定线：两条水平、一条旋转、一条淡出，示意判定线会动 -->
<g stroke-linecap="round">
<path d="M10 74 H110" stroke="url(#pgLineA)" stroke-width="3"/>
<path d="M14 94 H106" stroke="url(#pgLineB)" stroke-width="2.4" stroke-opacity=".75"/>
<g transform="rotate(-13 60 58)"><path d="M20 58 H100" stroke="#a78bfa" stroke-opacity=".55" stroke-width="2" stroke-dasharray="5 4"/></g>
<g transform="rotate(17 60 44)"><path d="M26 44 H94" stroke="#22d3ee" stroke-opacity=".35" stroke-width="1.8" stroke-dasharray="3 5"/></g>
</g>
<!-- 下落中的音符：TAP、DRAG、HOLD、FLICK -->
<g><animateTransform attributeName="transform" type="translate" values="0 -7;0 5;0 -7" dur="2.6s" repeatCount="indefinite"/>
<circle cx="42" cy="40" r="8" fill="url(#pgTap)" stroke="#d9feff" stroke-width="1.3"/>
<path d="M68 33 L74 40 L68 47 L62 40 Z" fill="#a78bfa" stroke="#e9d5ff" stroke-width="1.2"/>
</g>
<g><animateTransform attributeName="transform" type="translate" values="0 6;0 -6;0 6" dur="2.2s" repeatCount="indefinite"/>
<rect x="84" y="26" width="3" height="20" rx="1.5" fill="#f472b6" fill-opacity=".85"/>
<circle cx="85.5" cy="46" r="7" fill="#f472b6" stroke="#ffe4f3" stroke-width="1.2"/>
<path d="M24 34 q6 -7 12 0" fill="none" stroke="url(#pgFlick)" stroke-width="3" stroke-linecap="round"/>
<path d="M30 27 l6 7 l-6 7" fill="none" stroke="#fde68a" stroke-width="2" stroke-linecap="round" stroke-opacity=".9"/>
</g>
<g stroke="#67e8f9" stroke-opacity=".5" stroke-width="1.6" fill="none" stroke-linecap="round"><path d="M96 20 L104 20 M104 20 L104 28"/><path d="M24 104 L16 104 M16 104 L16 96"/></g>
</svg></div>`,
        };


        function renderGames(gamesArray, gridId, isDev) {
            const grid = document.getElementById(gridId);
            if (!grid) return;
            grid.innerHTML = '';
            isDev = isDev || false;
            // 检查游戏分区类型（碘队现役 / 氢队镜像 / 实用工具 / 开发中）
            const isHydrogenGames = gridId === 'hydrogenGameGrid';
            const isIodineGames = gridId === 'iodineGameGrid';
            gamesArray.forEach(game => {
                const card = document.createElement('div');
                card.className = 'game-card';
                if (isDev) card.classList.add('dev-card');
                // 添加游戏特定类名（仅对碘队现役游戏，避免工具卡 id 撞车）
                if (isIodineGames && !isDev) {
                    if (game.id === 1) card.classList.add('dandao');
                    if (game.id === 2) card.classList.add('evz');
                    if (game.id === 3) card.classList.add('phase-transfer');
                    if (game.id === 7) card.classList.add('chem-territory');
                    if (game.id === 11) card.classList.add('chem-territory-v2');
                }
                let gameIcon = '';
                if (isIodineGames && !isDev) {
                    // 碘队现役游戏：原创 SVG 微反应动效
                    gameIcon = GAME_ICONS[game.id] || '<div style="font-size: 3rem; opacity: 0.5;">&#128302;</div>';
                } else {
                    // 氢队镜像 / 实用工具 / 开发中：各自 emoji
                    gameIcon = `<div style="font-size: 3rem; opacity: ${isDev ? '0.4' : '1'};">${game.emoji}</div>`;
                }
                const isComingSoon = !game.link || isDev;
                const imgStyle = (isComingSoon || isDev) ? 'background: #1e293b; opacity: 0.6;' : '';
                const tagStyle = isDev ? 'background: #334155; color: #94a3b8;' : (isComingSoon ? 'background: #e5e7eb; color: #6b7280;' : '');
                const tagText = isDev ? '🚧 开发中' : (isComingSoon ? '即将上线' : game.tag);
                const btnDisabled = (isComingSoon || isDev) ? 'disabled style="background: #475569; cursor: not-allowed;"' : '';
                const btnText = isDev ? '🔧 重构中' : (isComingSoon ? '🔮 敬请期待' : (isHydrogenGames ? '🚀 立即游玩' : '🧪 立即游玩'));
                card.innerHTML = `
                    <div class="game-img" style="${imgStyle}">${gameIcon}</div>
                    <div class="game-info">
                        <h3>${game.name} <span class="game-tag" style="${tagStyle}">${tagText}</span></h3>
                        <div class="game-desc">${game.desc}</div>
                        <button class="play-btn" data-link="${game.link || ''}" data-new="${game.newWindow}" ${btnDisabled}>${btnText}</button>
                    </div>
                    <div class="adsorption-heat"></div>
                `;
                grid.appendChild(card);
                // 月读主题卡片粒子拼合动画
                if (document.body.getAttribute('data-theme') === 'tsukuyomi') {
                    initCardParticleAnimation(card);
                }
                // —— 每张卡只绑定一次事件 ——
                // （此前在函数尾部用 document.querySelectorAll('.play-btn') 全局重绑，
                //   而 renderGames 每个分区调用一次，导致同一按钮累积多个监听器：
                //   新标签方式打开会连开多个标签页，鼠标事件也会重复叠加。）
                const playBtn = card.querySelector('.play-btn');
                if (playBtn) {
                    playBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const link = playBtn.dataset.link;
                        if (!link) return;
                        if (playBtn.dataset.new === 'true') {
                            window.open(link, '_blank');
                        } else {
                            window.location.href = link;
                        }
                    });
                }
                card.addEventListener('mouseleave', () => {
                    card.style.setProperty('--mouse-x', '50%');
                    card.style.setProperty('--mouse-y', '50%');
                    card.style.transform = '';
                });
                card.addEventListener('mouseenter', function (e) {
                    if (!card._lastBurst || Date.now() - card._lastBurst > 600) {
                        card._lastBurst = Date.now();
                        spawnCardParticles(card, e.clientX, e.clientY);
                    }
                });
                card.addEventListener('mousemove', (e) => {
                    const rect = card.getBoundingClientRect();
                    const x = (e.clientX - rect.left) / rect.width;
                    const y = (e.clientY - rect.top) / rect.height;
                    card.style.setProperty('--mouse-x', (x * 100) + '%');
                    card.style.setProperty('--mouse-y', (y * 100) + '%');
                    card.style.transform = 'rotateX(' + ((y - 0.5) * -12) + 'deg) rotateY(' + ((x - 0.5) * 12) + 'deg)';
                });
            });
        }
        // ======================= 标签页切换系统 =======================
        function initTabs() {
            const tabBtns = document.querySelectorAll('.tab-btn');
            const tabPanes = document.querySelectorAll('.tab-pane');
            tabBtns.forEach(btn => {
                btn.addEventListener('click', () => {
                    const targetTab = btn.dataset.tab;
                    tabBtns.forEach(b => b.classList.remove('active'));
                    tabPanes.forEach(p => p.classList.remove('active'));
                    btn.classList.add('active');
                    const targetPane = document.getElementById(targetTab);
                    if (targetPane) {
                        targetPane.classList.add('active');
                        // 触发卡片逐个弹出
                        const grids = targetPane.querySelectorAll('.game-grid');
                        grids.forEach(g => {
                            g.classList.remove('stagger-cards');
                            void g.offsetWidth;
                            g.classList.add('stagger-cards');
                        });
                    }
                });
            });
        }
        function initGameTabs() {
            // 初始化所有游戏网格
            renderGames(iodineGames, 'iodineGameGrid', false);
            renderGames(iodineDevGames, 'iodineDevGrid', true);
            renderGames(hydrogenGames, 'hydrogenGameGrid', false);
            renderGames(toolsGames, 'toolsGameGrid', false);
            // 初始化标签页切换
            initTabs();
        }
        // ======================= 化学多主题系统 =======================
        const themes = {
            'iodine-vapor': '碘蒸气',
            'mercury': '汞齐银',
            'sulfur': '硫磺焰',
            'cinnabar': '辰砂红',
            'copper-sulfate': '胆矾蓝',
            'carbon': '活性炭',
            'classic-light': '经典浅色',
            'classic-dark': '经典暗色',
            'tsukuyomi': '月读',
            'cyber': '科技'
        };
        function initTheme() {
            const themeBtn = document.getElementById('themeSwitcher');
            const themeDropdown = document.getElementById('themeDropdown');
            const savedTheme = localStorage.getItem('chemical-theme') || 'classic-light';
            // 应用保存的主题
            applyTheme(savedTheme);
            updateThemeUI(savedTheme);
            // 切换按钮点击事件
            themeBtn.addEventListener('click', () => {
                themeDropdown.classList.toggle('show');
            });
            // 点击外部关闭下拉菜单
            document.addEventListener('click', (e) => {
                if (!e.target.closest('.theme-selector')) {
                    themeDropdown.classList.remove('show');
                }
            });
            // 主题选项点击事件
            document.querySelectorAll('.theme-option').forEach(option => {
                option.addEventListener('click', () => {
                    const theme = option.dataset.theme;
                    applyTheme(theme);
                    updateThemeUI(theme);
                    localStorage.setItem('chemical-theme', theme);
                    themeDropdown.classList.remove('show');
                    // 添加震荡波特效
                    createShockwave(option, false);
                });
            });
            // 监听其他页面的主题变化
            window.addEventListener('storage', (e) => {
                if (e.key === 'chemical-theme' && e.newValue) {
                    applyTheme(e.newValue);
                    updateThemeUI(e.newValue);
                }
            });
        }
        function applyTheme(theme) {
            const currentTheme = document.body.getAttribute('data-theme');
            const isSwitchingToTsukuyomi = theme === 'tsukuyomi' && currentTheme !== 'tsukuyomi';
            if (isSwitchingToTsukuyomi) {
                // 执行月读模式的特殊过渡
                executeTsukuyomiTransition(() => {
                    document.body.setAttribute('data-theme', theme);
                    document.body.classList.remove('dark');
                    manageHeroClasses(theme);
                    // 切换到月读模式时播放OPENING音乐
                    if (window.musicPlayer) {
                        window.musicPlayer.handleThemeChange(theme);
                    }
                });
            } else {
                // 执行月读模式的特殊过渡
                document.body.setAttribute('data-theme', theme);
                document.body.classList.remove('dark');
                manageHeroClasses(theme);
                // 切换主题时处理音乐
                if (window.musicPlayer && currentTheme !== theme) {
                    window.musicPlayer.handleThemeChange(theme);
                }
            }
        }
        function manageHeroClasses(theme) {
            const hero = document.querySelector('.hero');
            if (hero) {
                hero.classList.remove('vapor-animation-active');
                // 如果不是月读主题，添加蒸镀动画类
                if (theme !== 'tsukuyomi') {
                    setTimeout(() => {
                        hero.classList.add('vapor-animation-active');
                    }, 50);
                }
            }
        }
        function resetVaporDeposition() {
            const hero = document.querySelector('.hero');
            if (!hero) return;
                // 切换主题时处理音乐
            hero.classList.remove('vapor-animation-active');
            // 触发重排
            hero.offsetHeight;
                // 如果不是月读主题，添加蒸镀动画类
            setTimeout(() => {
                hero.classList.add('vapor-animation-active');
            }, 50);
        }
        // 月读模式过渡效果
        function executeTsukuyomiTransition(callback) {
            // 创建过渡层
            const transitionLayer = document.createElement('div');
            transitionLayer.className = 'tsukuyomi-transition';
            transitionLayer.style.cssText = `
                position: fixed;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                background: rgba(0, 0, 0, 0);
                z-index: 9999;
                pointer-events: none;
            `;
            document.body.appendChild(transitionLayer);
                // 如果不是月读主题，添加蒸镀动画类
            setTimeout(() => {
                transitionLayer.style.background = 'rgba(0, 0, 0, 0.95)';
                transitionLayer.style.transition = 'background 1.2s ease-in-out';
            }, 100);
                // 如果不是月读主题，添加蒸镀动画类
            setTimeout(() => {
                // 完全切换到月读模式
                document.body.setAttribute('data-theme', 'tsukuyomi');
                document.body.classList.remove('dark');
                manageHeroClasses('tsukuyomi');
                // 光柱从中心爆发（在月读模式下）
                createLightPillar(transitionLayer);
            }, 1400);
                // 如果不是月读主题，添加蒸镀动画类
            setTimeout(() => {
                createTsukuyomiParticles(transitionLayer);
            }, 2000);
                // 如果不是月读主题，添加蒸镀动画类
            setTimeout(() => {
                illuminateMirrorball();
                spawnMirrorballBurst();
            }, 2500);
                // 如果不是月读主题，添加蒸镀动画类
            setTimeout(() => {
                transitionLayer.style.background = 'rgba(0, 0, 0, 0)';
                transitionLayer.style.transition = 'background 1.0s ease-out';
                setTimeout(() => {
                    transitionLayer.remove();
                    callback();
                }, 1000);
            }, 4500);
        }
        // 创建光柱效果
        function createLightPillar(container) {
            const pillar = document.createElement('div');
            pillar.style.cssText = `
                position: absolute;
                top: 50%;
                left: 50%;
                width: 0;
                height: 0;
                background: radial-gradient(circle, rgba(224, 64, 144, 0.8) 0%, rgba(0, 184, 212, 0.6) 40%, transparent 70%);
                border-radius: 50%;
                transform: translate(-50%, -50%);
                transition: all 0.8s ease-out;
                box-shadow: 0 0 50px rgba(224, 64, 144, 0.6);
            `;
            container.appendChild(pillar);
                // 如果不是月读主题，添加蒸镀动画类
            setTimeout(() => {
                pillar.style.width = '300vw';
                pillar.style.height = '300vh';
                pillar.style.opacity = '0.3';
            }, 100);
                // 如果不是月读主题，添加蒸镀动画类
            setTimeout(() => {
                pillar.remove();
            }, 1000);
        }
        // 创建月读粒子效果
        function createTsukuyomiParticles(container) {
            const colors = ['#e04090', '#00b8d4', '#ffb74d'];
            const particleCount = 50;
            const particleElements = [];
            // 月读主题小物件列表
            const decorations = [
                'deco_neon-fish.png',
                'deco_neon-octopus.png',
                'deco_neon-cloud1.png',
                'deco_neon-cloud2.png',
                'icon_flash1.png',
                'icon_flash2.png',
                'icon_flash3.png'
            ];
            for (let i = 0; i < particleCount; i++) {
                const particle = document.createElement('div');
                const color = colors[Math.floor(Math.random() * colors.length)];
                const angle = (Math.PI * 2 * i) / particleCount;
                const distance = 100 + Math.random() * 200;
                particle.style.cssText = `
                    position: absolute;
                    width: ${2 + Math.random() * 4}px;
                    height: ${2 + Math.random() * 4}px;
                    background: ${color};
                    border-radius: 50%;
                    top: 50%;
                    left: 50%;
                    transform: translate(-50%, -50%);
                    opacity: 0;
                    box-shadow: 0 0 10px ${color};
                `;
                container.appendChild(particle);
                particleElements.push(particle);
                // 如果不是月读主题，添加蒸镀动画类
                setTimeout(() => {
                    particle.style.transition = 'all 1.2s ease-out';
                    particle.style.transform = `translate(calc(-50% + ${Math.cos(angle) * distance}px), calc(-50% + ${Math.sin(angle) * distance}px))`;
                    particle.style.opacity = '0.8';
                }, 100 + i * 20);
            }
            const decorationCount = 5 + Math.floor(Math.random() * 3); // 5-7个小物件
            for (let i = 0; i < decorationCount; i++) {
                const decoration = document.createElement('div');
                const decorationType = decorations[Math.floor(Math.random() * decorations.length)];
                const size = 30 + Math.random() * 40; // 30-70px
                const x = 10 + Math.random() * 80; // 10-90% 水平位置
                const y = 10 + Math.random() * 80; // 10-90% 垂直位置
                decoration.style.cssText = `
                    position: absolute;
                    width: ${size}px;
                    height: ${size}px;
                    background-image: url('effects/${decorationType}');
                    background-size: contain;
                    background-repeat: no-repeat;
                    background-position: center;
                    top: ${y}%;
                    left: ${x}%;
                    transform: translate(-50%, -50%) scale(0) rotate(${Math.random() * 360}deg);
                    opacity: 0;
                    transition: all 0.8s ease-out;
                    pointer-events: none;
                    z-index: 10;
                `;
                container.appendChild(decoration);
                particleElements.push(decoration);
                // 如果不是月读主题，添加蒸镀动画类
                setTimeout(() => {
                    decoration.style.transform = `translate(-50%, -50%) scale(1) rotate(${Math.random() * 360}deg)`;
                    decoration.style.opacity = '0.9';
                }, 800 + i * 200);
                // 如果不是月读主题，添加蒸镀动画类
                setTimeout(() => {
                    decoration.style.transition = 'all 1.0s ease-out';
                    decoration.style.transform = `translate(-50%, -50%) scale(0.5) rotate(${Math.random() * 720}deg)`;
                    decoration.style.opacity = '0';
                }, 2500 + i * 200);
            }
                // 如果不是月读主题，添加蒸镀动画类
            setTimeout(() => {
                particleElements.forEach((particle, index) => {
                    setTimeout(() => {
                        particle.style.transition = 'opacity 1.0s ease-out';
                        particle.style.opacity = '0';
                    }, index * 30);
                });
            }, 2000);
                // 如果不是月读主题，添加蒸镀动画类
            setTimeout(() => {
                particleElements.forEach(particle => particle.remove());
            }, 4500);
        }
        // 镜球亮起效果
        function illuminateMirrorball() {
            const mirrorball = document.querySelector('.tsukuyomi-mirrorball');
            if (!mirrorball) return;
            // 创建镜球光晕
            const glow = document.createElement('div');
            glow.style.cssText = `
                position: absolute;
                top: 50%;
                left: 50%;
                width: 100%;
                height: 100%;
                background: radial-gradient(circle, rgba(224, 64, 144, 0.6) 0%, transparent 70%);
                border-radius: 50%;
                transform: translate(-50%, -50%) scale(0);
                opacity: 0;
                transition: all 0.8s ease-out;
                pointer-events: none;
            `;
            mirrorball.appendChild(glow);
                // 如果不是月读主题，添加蒸镀动画类
            setTimeout(() => {
                glow.style.transform = 'translate(-50%, -50%) scale(3)';
                glow.style.opacity = '1';
            }, 100);
                // 如果不是月读主题，添加蒸镀动画类
            setTimeout(() => {
                glow.style.transition = 'opacity 0.5s ease-out';
                glow.style.opacity = '0';
                setTimeout(() => {
                    glow.remove();
                }, 500);
            }, 1500);
        }
        function spawnMirrorballBurst() {
            const mirrorball = document.querySelector('.tsukuyomi-mirrorball');
            if (!mirrorball) return;
            const rect = mirrorball.getBoundingClientRect();
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const colors = ['#e04090','#00b8d4','#ffb74d','#fff','#ff6bb5','#40e0ff'];
            for (let i = 0; i < 60; i++) {
                const p = document.createElement('div');
                p.className = 'theme-burst-particle';
                const size = 3 + Math.random() * 6;
                const angle = Math.random() * Math.PI * 2;
                const dist = 80 + Math.random() * 400;
                const color = colors[Math.floor(Math.random() * colors.length)];
                p.style.cssText = 'position:fixed;pointer-events:none;z-index:9999;border-radius:50%;' +
                    'width:' + size + 'px;height:' + size + 'px;background:' + color + ';' +
                    'left:' + (cx - size/2) + 'px;top:' + (cy - size/2) + 'px;' +
                    '--bx:' + (Math.cos(angle) * dist) + 'px;--by:' + (Math.sin(angle) * dist) + 'px;' +
                    'box-shadow:0 0 ' + (size*2) + 'px ' + color + ';' +
                    'animation:burst-fly ' + (0.8 + Math.random() * 1.2) + 's cubic-bezier(0,1,0.3,1) forwards;' +
                    'animation-delay:' + (Math.random() * 0.3) + 's;';
                document.body.appendChild(p);
                setTimeout(function() { p.remove(); }, 2000);
            }
        }

        function updateThemeUI(theme) {
            const themeBtn = document.getElementById('themeSwitcher');
            const themeName = document.querySelector('.theme-name');
            const themeOptions = document.querySelectorAll('.theme-option');
            // 更新按钮显示
            themeName.textContent = themes[theme];
            // 更新活动状态
            themeOptions.forEach(option => {
                option.classList.toggle('active', option.dataset.theme === theme);
            });
        }
        // ======================= 音乐播放器系统 =======================
        function initMusicPlayer() {
            // 音乐数据
            const musicData = {
                global: [
                    { file: 'ALL-FUSHI.mp3', title: 'FUSHI', duration: '3:40' },
                    { file: 'IROHA.mp3', title: "IROHA's Dancing All Night", duration: '1:30' },
                    { file: 'ALL-ヤチヨ降臨.mp3', title: 'ヤチヨ降臨', duration: '4:02' },
                    { file: 'ALL-私の好きだったもの.mp3', title: '私の好きだったもの', duration: '1:48' },
                    { file: 'All-月影.mp3', title: '月影', duration: '4:32' },
                    { file: 'His Theme.mp3', title: 'His Theme', duration: '3:30' }
                ],
                tsukuyomi: [
                    { file: 'OPENING ACT@TSUKUYOMI.mp3', title: 'OPENING ACT@TSUKUYOMI', duration: '3:38' },
                    { file: 'TSUKUYOMI.mp3', title: 'TSUKUYOMI', duration: '6:44' },
                    { file: 'IROHA.mp3', title: "IROHA's Dancing All Night", duration: '1:30' },
                    { file: 'うつし世の姫.mp3', title: 'うつし世の姫', duration: '6:43' },
                    { file: 'かぐやと彩葉.mp3', title: 'かぐやと彩葉', duration: '3:08' },
                    { file: 'His Theme.mp3', title: 'His Theme', duration: '3:30' }
                ]
            };
            // 音乐播放器状态 - 从localStorage恢复
            let currentMusic = localStorage.getItem('currentMusic') || null;
            let isPlaying = localStorage.getItem('musicPlaying') === 'true';
            let currentVolume = parseFloat(localStorage.getItem('musicVolume')) || 0.5;
            let audioElement = null;
            let fadeTimeout = null;
            // 创建音频元素
            function createAudioElement() {
                if (audioElement) {
                    audioElement.pause();
                    audioElement.remove();
                }
                audioElement = new Audio();
                audioElement.volume = currentVolume;
                audioElement.loop = false;
                // 播放结束事件
                audioElement.addEventListener('ended', () => {
                    playNextMusic();
                });
                // 保存状态
                audioElement.addEventListener('play', () => {
                    isPlaying = true;
                    localStorage.setItem('musicPlaying', 'true');
                    updateMusicUI();
                });
                audioElement.addEventListener('pause', () => {
                    isPlaying = false;
                    localStorage.setItem('musicPlaying', 'false');
                    updateMusicUI();
                });
            }
            // 平滑音量切换
            function smoothVolumeChange(targetVolume, duration = 500) {
                if (!audioElement) return;
                const startVolume = audioElement.volume;
                const volumeDiff = targetVolume - startVolume;
                const startTime = Date.now();
                function updateVolume() {
                    const elapsed = Date.now() - startTime;
                    const progress = Math.min(elapsed / duration, 1);
                    audioElement.volume = startVolume + (volumeDiff * progress);
                    if (progress < 1) {
                        requestAnimationFrame(updateVolume);
                    }
                }
                updateVolume();
            }
            // 播放音乐
            function playMusic(musicFile) {
                if (!musicFile) return;
                // 如果正在播放，先淡出
                if (isPlaying && audioElement) {
                    smoothVolumeChange(0, 300);
                    setTimeout(() => {
                        loadAndPlayMusic(musicFile);
                    }, 300);
                } else {
                    loadAndPlayMusic(musicFile);
                }
            }
            // 加载并播放音乐
            function loadAndPlayMusic(musicFile) {
                createAudioElement();
                audioElement.src = `voice/${musicFile}`;
                audioElement.play().then(() => {
                    currentMusic = musicFile;
                    localStorage.setItem('currentMusic', musicFile);
                    updateMusicUI();
                    smoothVolumeChange(currentVolume, 500);
                }).catch(err => {
                    console.error('音频加载错误:', err);
                    isPlaying = false;
                    updateMusicUI();
                });
            }
            // 暂停音乐
            function pauseMusic() {
                if (!audioElement || !isPlaying) return;
                smoothVolumeChange(0, 300);
                setTimeout(() => {
                    audioElement.pause();
                    isPlaying = false;
                    updateMusicUI();
                }, 300);
            }
            // 停止音乐
            function stopMusic() {
                if (!audioElement) return;
                smoothVolumeChange(0, 300);
                setTimeout(() => {
                    audioElement.pause();
                    audioElement.currentTime = 0;
                    isPlaying = false;
                    currentMusic = null;
                    localStorage.removeItem('currentMusic');
                    updateMusicUI();
                }, 300);
            }
            // 播放下一首
            function playNextMusic() {
                const currentTheme = document.body.getAttribute('data-theme');
                const playlist = currentTheme === 'tsukuyomi' ? musicData.tsukuyomi : musicData.global;
                const currentIndex = playlist.findIndex(music => music.file === currentMusic);
                const nextIndex = (currentIndex + 1) % playlist.length;
                const nextMusic = playlist[nextIndex];
                playMusic(nextMusic.file);
            }
            // 获取当前播放列表
            function getCurrentPlaylist() {
                const currentTheme = document.body.getAttribute('data-theme');
                return currentTheme === 'tsukuyomi' ? musicData.tsukuyomi : musicData.global;
            }
            // 更新音乐UI
            function updateMusicUI() {
                const musicStatus = document.getElementById('musicStatus');
                const playPauseBtn = document.getElementById('musicPlayPauseBtn');
                if (musicStatus) {
                    musicStatus.textContent = isPlaying ? '正在播放' : '暂停';
                }
                if (playPauseBtn) {
                    playPauseBtn.textContent = isPlaying ? '⏸️ 暂停' : '▶️ 播放';
                }
                // 更新播放列表UI
                updatePlaylistUI();
            }
            // 更新播放列表UI
            function updatePlaylistUI() {
                const playlistContainer = document.getElementById('musicPlaylist');
                if (!playlistContainer) return;
                const playlist = getCurrentPlaylist();
                playlistContainer.innerHTML = '';
                playlist.forEach((music, index) => {
                    const musicItem = document.createElement('div');
                    musicItem.className = 'music-item';
                    musicItem.classList.toggle('active', music.file === currentMusic);
                    musicItem.innerHTML = `
                        <span class="music-item-title">${music.title}</span>
                        <span class="music-item-duration">${music.duration}</span>
                    `;
                    musicItem.addEventListener('click', () => {
                        playMusic(music.file);
                    });
                    playlistContainer.appendChild(musicItem);
                });
            }
            // 初始化音乐播放器UI
            function initMusicUI() {
                const musicToggleBtn = document.getElementById('musicToggleBtn');
                const musicDropdown = document.getElementById('musicDropdown');
                const musicCloseBtn = document.getElementById('musicCloseBtn');
                const musicPlayPauseBtn = document.getElementById('musicPlayPauseBtn');
                const musicStopBtn = document.getElementById('musicStopBtn');
                const musicNextBtn = document.getElementById('musicNextBtn');
                const musicVolume = document.getElementById('musicVolume');
                const volumeValue = document.getElementById('volumeValue');
                // 音乐按钮点击事件
                if (musicToggleBtn) {
                    musicToggleBtn.addEventListener('click', () => {
                        musicDropdown.classList.toggle('show');
                    });
                }
                // 关闭按钮
                if (musicCloseBtn) {
                    musicCloseBtn.addEventListener('click', () => {
                        musicDropdown.classList.remove('show');
                    });
                }
                // 播放/暂停按钮
                if (musicPlayPauseBtn) {
                    musicPlayPauseBtn.addEventListener('click', () => {
                        if (isPlaying) {
                            pauseMusic();
                        } else {
                            if (currentMusic) {
            // 加载并播放音乐
                                audioElement.play().then(() => {
                                    isPlaying = true;
                                    smoothVolumeChange(currentVolume, 500);
                                    updateMusicUI();
                                });
                            } else {
            // 更新播放列表UI
                                const playlist = getCurrentPlaylist();
                                if (playlist.length > 0) {
                                    playMusic(playlist[0].file);
                                }
                            }
                        }
                    });
                }
                // 停止按钮
                if (musicStopBtn) {
                    musicStopBtn.addEventListener('click', stopMusic);
                }
                // 下一首按钮
                if (musicNextBtn) {
                    musicNextBtn.addEventListener('click', playNextMusic);
                }
                // 音量控制
                if (musicVolume) {
                    musicVolume.value = currentVolume * 100;
                    if (volumeValue) {
                        volumeValue.textContent = `${Math.round(currentVolume * 100)}%`;
                    }
                    musicVolume.addEventListener('input', (e) => {
                        currentVolume = e.target.value / 100;
                        localStorage.setItem('musicVolume', currentVolume.toString());
                        if (audioElement && isPlaying) {
                            audioElement.volume = currentVolume;
                        }
                        if (volumeValue) {
                            volumeValue.textContent = `${e.target.value}%`;
                        }
                    });
                }
            // 点击外部关闭下拉菜单
                document.addEventListener('click', (e) => {
                    if (!e.target.closest('.music-player')) {
                        musicDropdown.classList.remove('show');
                    }
                });
                // 更新播放列表UI
                updatePlaylistUI();
                updateMusicUI();
            }
            // 主题切换时的音乐处理
            function handleThemeChange(newTheme) {
                if (newTheme === 'tsukuyomi') {
                    // 切换到月读模式，播放OPENING音乐
                    const openingMusic = musicData.tsukuyomi.find(m => m.file === 'OPENING ACT@TSUKUYOMI.mp3');
                    if (openingMusic) {
                        playMusic(openingMusic.file);
                    }
                } else {
                    // 切换到其他主题，播放全局音乐
                    const playlist = musicData.global;
                    if (playlist.length > 0) {
                        playMusic(playlist[0].file);
                    }
                }
            }
            // 恢复之前的播放状态
            function restorePlaybackState() {
                if (currentMusic) {
            // 加载并播放音乐
                    createAudioElement();
                    audioElement.src = `voice/${currentMusic}`;
            // 加载并播放音乐
                    audioElement.play().then(() => {
                        // 恢复音量
                        smoothVolumeChange(currentVolume, 1000);
                        updateMusicUI();
                    }).catch(err => {
                        console.error('音频播放错误:', err);
                        // 恢复失败，播放随机音乐
                        autoPlayRandomMusic();
                    });
                } else {
                        // 恢复失败，播放随机音乐
                    autoPlayRandomMusic();
                }
            }
            // 自动播放随机音乐
            function autoPlayRandomMusic() {
                const currentTheme = document.body.getAttribute('data-theme') || 'tsukuyomi';
                const playlist = currentTheme === 'tsukuyomi' ? musicData.tsukuyomi : musicData.global;
                if (playlist.length > 0) {
                    // 随机选择一首音乐
                    const randomIndex = Math.floor(Math.random() * playlist.length);
                    const randomMusic = playlist[randomIndex];
                // 如果不是月读主题，添加蒸镀动画类
                    setTimeout(() => {
                        playMusic(randomMusic.file);
                    }, 1000);
                }
            }
            // 初始化
            initMusicUI();
            restorePlaybackState();
            // 暴露全局方法
            window.musicPlayer = {
                play: playMusic,
                pause: pauseMusic,
                stop: stopMusic,
                next: playNextMusic,
                handleThemeChange: handleThemeChange,
                autoPlay: autoPlayRandomMusic
            };
        }
        // ======================= 分子Canvas动画 =======================
        function initMoleculeCanvas() {
            const canvas = document.getElementById('moleculeCanvas');
            if (!canvas) return;
            const ctx = canvas.getContext('2d');
            const hero = document.querySelector('.hero');
            function resizeCanvas() {
                const rect = hero.getBoundingClientRect();
                canvas.width = rect.width;
                canvas.height = rect.height;
                // 科技模式：窗口缩放后重建二进制雨列
                if (window.cyberDrops) initCyberRain();
            }
            resizeCanvas();
            window.addEventListener('resize', resizeCanvas);
            // 鼠标交互
            let mouseX = null;
            let mouseY = null;
            canvas.addEventListener('mousemove', (e) => {
                const rect = canvas.getBoundingClientRect();
                mouseX = e.clientX - rect.left;
                mouseY = e.clientY - rect.top;
            });
            canvas.addEventListener('mouseleave', () => {
                mouseX = null;
                mouseY = null;
            });
            // 分子数据（增加碘分子I₂）
            const molecules = [
                { x: 100, y: 100, vx: 0.5, vy: 0.3, angle: 0, bondLength: 30, anchorX: 100, anchorY: 100, type: 'diatomic' },
                { x: 300, y: 150, vx: -0.3, vy: 0.4, angle: 45, bondLength: 35, anchorX: 300, anchorY: 150, type: 'diatomic' },
                { x: 500, y: 80, vx: 0.4, vy: -0.2, angle: 90, bondLength: 32, anchorX: 500, anchorY: 80, type: 'diatomic' },
                { x: 200, y: 200, vx: -0.2, vy: -0.3, angle: 120, bondLength: 28, anchorX: 200, anchorY: 200, type: 'diatomic' },
                { x: 400, y: 250, vx: 0.3, vy: 0.2, angle: 30, bondLength: 25, anchorX: 400, anchorY: 250, type: 'diatomic' },
                { x: 150, y: 300, vx: -0.4, vy: 0.1, angle: 60, bondLength: 30, anchorX: 150, anchorY: 300, type: 'diatomic' },
                { x: 350, y: 120, vx: 0.2, vy: -0.4, angle: 15, bondLength: 0, anchorX: 350, anchorY: 120, type: 'water' },
                { x: 250, y: 180, vx: 0.08, vy: 0.05, angle: 90, bondLength: 50, anchorX: 250, anchorY: 180, type: 'iodine', color: '#5c2d91', glowColor: '#9b3d6b' }
            ];
            function getMoleculeColors(isDark) {
                if (isDark) {
                    return [
                        { atom1: '#c4b5fd', atom2: '#e9d5ff', bond: 'rgba(139, 92, 246, 0.4)' },
                        { atom1: '#fcd34d', atom2: '#fde68a', bond: 'rgba(217, 119, 6, 0.4)' },
                        { atom1: '#93c5fd', atom2: '#bfdbfe', bond: 'rgba(59, 130, 246, 0.4)' },
                        { atom1: '#86efac', atom2: '#bbf7d0', bond: 'rgba(16, 185, 129, 0.4)' },
                        { atom1: '#fca5a5', atom2: '#f87171', bond: 'rgba(239, 68, 68, 0.4)' },
                        { atom1: '#c7d2fe', atom2: '#a5b4fc', bond: 'rgba(99, 102, 241, 0.4)' },
                        { atom1: '#93c5fd', atom2: '#60a5fa', atom3: '#3b82f6', bond: 'rgba(59, 130, 246, 0.4)' }
                    ];
                } else {
                    return [
                        { atom1: '#a78bfa', atom2: '#c4b5fd', bond: 'rgba(139, 92, 246, 0.3)' },
                        { atom1: '#fbbf24', atom2: '#f59e0b', bond: 'rgba(245, 158, 11, 0.3)' },
                        { atom1: '#60a5fa', atom2: '#3b82f6', bond: 'rgba(59, 130, 246, 0.3)' },
                        { atom1: '#34d399', atom2: '#10b981', bond: 'rgba(16, 185, 129, 0.3)' },
                        { atom1: '#f87171', atom2: '#ef4444', bond: 'rgba(239, 68, 68, 0.3)' },
                        { atom1: '#a5b4fc', atom2: '#818cf8', bond: 'rgba(99, 102, 241, 0.3)' },
                        { atom1: '#60a5fa', atom2: '#3b82f6', atom3: '#2563eb', bond: 'rgba(59, 130, 246, 0.3)' }
                    ];
                }
            }
            function drawMolecule(mol, colors) {
                ctx.save();
                ctx.translate(mol.x, mol.y);
                ctx.rotate(mol.angle * Math.PI / 180);
                if (mol.type === 'water') {
                    // 绘制水分子（H2O，V形）
                    ctx.shadowBlur = 4;
                    ctx.shadowColor = colors.bond;
                    ctx.strokeStyle = colors.bond;
                    ctx.lineWidth = 2;
                    // 绘制两条化学键
                    ctx.beginPath();
                    ctx.moveTo(0, 0);
                    ctx.lineTo(-20, 15);
                    ctx.moveTo(0, 0);
                    ctx.lineTo(20, 15);
                    ctx.stroke();
                    ctx.shadowBlur = 0;
                    // 绘制氧原子（中心，较大）
                    const oxygenGradient = ctx.createRadialGradient(-2, -2, 1, 0, 0, 10);
                    oxygenGradient.addColorStop(0, 'rgba(255,255,255,0.8)');
                    oxygenGradient.addColorStop(0.3, colors.atom1);
                    oxygenGradient.addColorStop(1, 'rgba(0,0,0,0.3)');
                    ctx.fillStyle = oxygenGradient;
                    ctx.beginPath();
                    ctx.arc(0, 0, 10, 0, Math.PI * 2);
                    ctx.fill();
                    // 绘制氢原子1
                    const hydrogen1Gradient = ctx.createRadialGradient(-20-2, 15-2, 1, -20, 15, 6);
                    hydrogen1Gradient.addColorStop(0, 'rgba(255,255,255,0.8)');
                    hydrogen1Gradient.addColorStop(0.3, colors.atom2);
                    hydrogen1Gradient.addColorStop(1, 'rgba(0,0,0,0.3)');
                    ctx.fillStyle = hydrogen1Gradient;
                    ctx.beginPath();
                    ctx.arc(-20, 15, 6, 0, Math.PI * 2);
                    ctx.fill();
                    // 绘制氢原子2
                    const hydrogen2Gradient = ctx.createRadialGradient(20-2, 15-2, 1, 20, 15, 6);
                    hydrogen2Gradient.addColorStop(0, 'rgba(255,255,255,0.8)');
                    hydrogen2Gradient.addColorStop(0.3, colors.atom3);
                    hydrogen2Gradient.addColorStop(1, 'rgba(0,0,0,0.3)');
                    ctx.fillStyle = hydrogen2Gradient;
                    ctx.beginPath();
                    ctx.arc(20, 15, 6, 0, Math.PI * 2);
                    ctx.fill();
                } else if (mol.type === 'iodine') {
                    // 绘制碘分子I₂（两个大原子，长键）
                    ctx.shadowBlur = 6;
                    ctx.shadowColor = mol.glowColor || '#9b3d6b';
                    ctx.strokeStyle = colors.bond;
                    ctx.lineWidth = 3;
                    ctx.setLineDash([5, 3]);
                    ctx.beginPath();
                    ctx.moveTo(-mol.bondLength/2, 0);
                    ctx.lineTo(mol.bondLength/2, 0);
                    ctx.stroke();
                    ctx.shadowBlur = 0;
                    // 绘制碘原子1（大半径，深紫色）
                    const iodine1Gradient = ctx.createRadialGradient(-mol.bondLength/2-3, -3, 1, -mol.bondLength/2, 0, 12);
                    iodine1Gradient.addColorStop(0, 'rgba(255,255,255,0.9)');
                    iodine1Gradient.addColorStop(0.2, mol.color || '#5c2d91');
                    iodine1Gradient.addColorStop(0.8, 'rgba(30,30,30,0.4)');
                    iodine1Gradient.addColorStop(1, 'rgba(0,0,0,0.3)');
                    ctx.fillStyle = iodine1Gradient;
                    ctx.beginPath();
                    ctx.arc(-mol.bondLength/2, 0, 12, 0, Math.PI * 2);
                    ctx.fill();
                    // 绘制碘原子2（大半径，深紫色）
                    const iodine2Gradient = ctx.createRadialGradient(mol.bondLength/2-3, -3, 1, mol.bondLength/2, 0, 12);
                    iodine2Gradient.addColorStop(0, 'rgba(255,255,255,0.9)');
                    iodine2Gradient.addColorStop(0.2, mol.color || '#5c2d91');
                    iodine2Gradient.addColorStop(0.8, 'rgba(30,30,30,0.4)');
                    iodine2Gradient.addColorStop(1, 'rgba(0,0,0,0.3)');
                    ctx.fillStyle = iodine2Gradient;
                    ctx.beginPath();
                    ctx.arc(mol.bondLength/2, 0, 12, 0, Math.PI * 2);
                    ctx.fill();
                    // 碘分子周围的光晕效果
                    if (mouseX !== null && mouseY !== null) {
                        const dx = mol.x - mouseX;
                        const dy = mol.y - mouseY;
                        const distance = Math.sqrt(dx * dx + dy * dy);
                        if (distance < 100 && distance > 0) {
                            ctx.save();
                            ctx.globalAlpha = 0.3 * (1 - distance / 100);
                            ctx.fillStyle = mol.glowColor || '#9b3d6b';
                            ctx.beginPath();
                            ctx.arc(mol.x, mol.y, 20 + 10 * (1 - distance / 100), 0, Math.PI * 2);
                            ctx.fill();
                            ctx.restore();
                        }
                    }
                } else {
                    // 绘制水分子（H2O，V形）
                    ctx.shadowBlur = 4;
                    ctx.shadowColor = colors.bond;
                    ctx.strokeStyle = colors.bond;
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.moveTo(-mol.bondLength/2, 0);
                    ctx.lineTo(mol.bondLength/2, 0);
                    ctx.stroke();
                    ctx.shadowBlur = 0;
                    // 绘制原子1（带径向渐变的球体效果）
                    const atom1Gradient = ctx.createRadialGradient(-mol.bondLength/2-2, -2, 1, -mol.bondLength/2, 0, 8);
                    atom1Gradient.addColorStop(0, 'rgba(255,255,255,0.8)');
                    atom1Gradient.addColorStop(0.3, colors.atom1);
                    atom1Gradient.addColorStop(1, 'rgba(0,0,0,0.3)');
                    ctx.fillStyle = atom1Gradient;
                    ctx.beginPath();
                    ctx.arc(-mol.bondLength/2, 0, 8, 0, Math.PI * 2);
                    ctx.fill();
                    // 绘制原子2（带径向渐变的球体效果）
                    const atom2Gradient = ctx.createRadialGradient(mol.bondLength/2-2, -2, 1, mol.bondLength/2, 0, 8);
                    atom2Gradient.addColorStop(0, 'rgba(255,255,255,0.8)');
                    atom2Gradient.addColorStop(0.3, colors.atom2);
                    atom2Gradient.addColorStop(1, 'rgba(0,0,0,0.3)');
                    ctx.fillStyle = atom2Gradient;
                    ctx.beginPath();
                    ctx.arc(mol.bondLength/2, 0, 8, 0, Math.PI * 2);
                    ctx.fill();
                }
                ctx.restore();
            }
            // 视口检测暂停动画
            let animationId = null;
            let isPaused = false;
            const observer = new IntersectionObserver((entries) => {
                entries.forEach(entry => {
                    if (entry.isIntersecting) {
                        if (isPaused) {
                            isPaused = false;
                            animate();
                        }
                    } else {
                        isPaused = true;
                        if (animationId) {
                            cancelAnimationFrame(animationId);
                            animationId = null;
                        }
                    }
                });
            }, { threshold: 0.1 });
            observer.observe(hero);
            // ======================= 月读粒子系统 =======================
            function initTsukuyomiParticles() {
                // 月读粒子数据
                window.tsukuyomiParticles = [];
                const colors = ['#e04090', '#00b8d4', '#ffb74d'];
                const notes = ['♪', '♫', '♩'];
                for (let i = 0; i < 40; i++) {
                    window.tsukuyomiParticles.push({
                        x: Math.random() * canvas.width,
                        y: Math.random() * canvas.height,
                        vx: (Math.random() - 0.5) * 0.5,
                        vy: (Math.random() - 0.5) * 0.5,
                        size: Math.random() * 3 + 1,
                        color: colors[Math.floor(Math.random() * colors.length)],
                        opacity: Math.random() * 0.5 + 0.3,
                        breathPhase: Math.random() * Math.PI * 2,
                        // 前 50% 粒子为音符（彩叶的歌声《Remember》主题）
                        note: i < 20 ? notes[Math.floor(Math.random() * notes.length)] : null
                    });
                }
                // 兔子彩蛋定时器
                window.rabbitTimer = null;
                window.rabbitActive = false;
            }
            function drawTsukuyomiParticles() {
                // 绘制月读粒子
                window.tsukuyomiParticles.forEach(particle => {
                    // 更新位置
                    particle.x += particle.vx;
                    particle.y += particle.vy;
                    // 边界反弹
                    if (particle.x < 0 || particle.x > canvas.width) particle.vx *= -1;
                    if (particle.y < 0 || particle.y > canvas.height) particle.vy *= -1;
                    // 呼吸式闪烁
                    particle.breathPhase += 0.05;
                    const breathOpacity = particle.opacity * (0.7 + 0.3 * Math.sin(particle.breathPhase));
            // 分子数据（增加碘分子I₂）
                    ctx.save();
                    ctx.globalAlpha = breathOpacity;
                    if (particle.note) {
                        // 音符粒子：飘动的歌声符号（1.5 倍大小）
                        ctx.font = (particle.size * 5.1) + 'px "Segoe UI Symbol", "Noto Music", serif';
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        ctx.fillStyle = particle.color;
                        ctx.shadowBlur = 12;
                        ctx.shadowColor = particle.color;
                        ctx.fillText(particle.note, particle.x, particle.y);
                    } else {
                        // 普通光点粒子
                        ctx.fillStyle = particle.color;
                        ctx.shadowBlur = 10;
                        ctx.shadowColor = particle.color;
                        ctx.beginPath();
                        ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
                        ctx.fill();
                    }
                    ctx.restore();
                });
                // 偶尔混入碘蒸气粒子
                if (Math.random() < 0.02) {
                    const iodineParticle = window.tsukuyomiParticles.find(p => p.color === '#5c2d91');
                    if (!iodineParticle) {
                        window.tsukuyomiParticles.push({
                            x: Math.random() * canvas.width,
                            y: Math.random() * canvas.height,
                            vx: (Math.random() - 0.5) * 0.3,
                            vy: (Math.random() - 0.5) * 0.3,
                            size: 2,
                            color: '#5c2d91',
                            opacity: 0.4,
                            breathPhase: Math.random() * Math.PI * 2
                        });
                    }
                }
            }
            // 初始化月读粒子系统
            initTsukuyomiParticles();
            // ======================= 科技模式特效（二进制数据雨 + 电流电弧） =======================
            function initCyberRain() {
                const fontSize = 16;
                const cols = Math.max(1, Math.ceil(canvas.width / fontSize));
                window.cyberDrops = [];
                for (let i = 0; i < cols; i++) {
                    window.cyberDrops.push(Math.floor(Math.random() * -120));
                }
            }
            function drawCyberRain(ctx) {
                const fontSize = 16;
                // 半透明拖尾（不 clearRect，模拟数据雨残影）
                ctx.fillStyle = 'rgba(4, 6, 15, 0.10)';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.font = 'bold ' + fontSize + 'px Consolas, "Courier New", monospace';
                const chars = '010101';
                for (let i = 0; i < window.cyberDrops.length; i++) {
                    const char = chars[Math.floor(Math.random() * chars.length)];
                    const x = i * fontSize;
                    const y = window.cyberDrops[i] * fontSize;
                    // 大部分青色，偶发品红亮点
                    ctx.fillStyle = Math.random() < 0.92 ? 'rgba(0, 240, 255, 0.85)' : 'rgba(255, 0, 168, 0.9)';
                    ctx.shadowBlur = 8;
                    ctx.shadowColor = '#00f0ff';
                    ctx.fillText(char, x, y);
                    ctx.shadowBlur = 0;
                    if (y > canvas.height + 40 && Math.random() > 0.975) {
                        window.cyberDrops[i] = Math.floor(Math.random() * -60);
                    }
                    window.cyberDrops[i]++;
                }
            }
            function genCyberArc() {
                const x1 = Math.random() * canvas.width;
                const y1 = -10;
                const x2 = Math.random() * canvas.width;
                const y2 = Math.random() * canvas.height * 0.6;
                const segs = 5 + Math.floor(Math.random() * 4);
                const pts = [{ x: x1, y: y1 }];
                for (let i = 1; i < segs; i++) {
                    pts.push({
                        x: x1 + ((x2 - x1) * i) / segs + (Math.random() - 0.5) * 46,
                        y: y1 + ((y2 - y1) * i) / segs + (Math.random() - 0.5) * 36
                    });
                }
                pts.push({ x: x2, y: y2 });
                return pts;
            }
            function drawCyberArcs(ctx) {
                // 随机生成新电弧
                if (Math.random() < 0.02) {
                    window.cyberArcs = window.cyberArcs || [];
                    window.cyberArcs.push({ points: genCyberArc(), life: 1 });
                }
                if (!window.cyberArcs) return;
                window.cyberArcs = window.cyberArcs.filter(a => a.life > 0);
                window.cyberArcs.forEach(arc => {
                    arc.life -= 0.06;
                    const alpha = Math.max(0, arc.life);
                    ctx.beginPath();
                    ctx.moveTo(arc.points[0].x, arc.points[0].y);
                    for (let i = 1; i < arc.points.length; i++) ctx.lineTo(arc.points[i].x, arc.points[i].y);
                    ctx.strokeStyle = 'rgba(0, 240, 255, ' + (alpha * 0.85) + ')';
                    ctx.lineWidth = 1.6;
                    ctx.shadowBlur = 14;
                    ctx.shadowColor = '#00f0ff';
                    ctx.stroke();
                    // 白色核心
                    ctx.strokeStyle = 'rgba(255, 255, 255, ' + (alpha * 0.4) + ')';
                    ctx.lineWidth = 0.6;
                    ctx.stroke();
                    ctx.shadowBlur = 0;
                });
            }
            initCyberRain();
            function animate() {
                if (isPaused) return;
                const theme = document.body.getAttribute('data-theme');
                const isTsukuyomi = theme === 'tsukuyomi';
                const isCyber = theme === 'cyber';
                if (isCyber) {
                    // 科技模式：二进制数据雨 + 电流电弧（保留拖尾，不 clearRect）
                    drawCyberRain(ctx);
                    drawCyberArcs(ctx);
                } else {
                    ctx.clearRect(0, 0, canvas.width, canvas.height);
                    if (isTsukuyomi) {
                        // 月读粒子系统
                        drawTsukuyomiParticles();
                    } else {
                        // 原始分子系统
                        const isDark = document.body.classList.contains('dark');
                    const colors = getMoleculeColors(isDark);
                    molecules.forEach((mol, index) => {
                        // 更新位置
                        mol.x += mol.vx;
                        mol.y += mol.vy;
                        mol.angle += 0.5;
                    // 边界弹簧力（软边界）
                    const edgeForce = 0.001;
                    const margin = 50;
                    if (mol.x < margin) mol.vx += edgeForce * (margin - mol.x);
                    if (mol.x > canvas.width - margin) mol.vx -= edgeForce * (mol.x - (canvas.width - margin));
                    if (mol.y < margin) mol.vy += edgeForce * (margin - mol.y);
                    if (mol.y > canvas.height - margin) mol.vy -= edgeForce * (mol.y - (canvas.height - margin));
                    // 各自锚点的简谐力
                        mol.vx += (mol.anchorX - mol.x) * 0.0001;
                        mol.vy += (mol.anchorY - mol.y) * 0.0001;
                    // 碘分子周围的光晕效果
                        if (mouseX !== null && mouseY !== null) {
                            const dx = mol.x - mouseX;
                            const dy = mol.y - mouseY;
                            const distance = Math.sqrt(dx * dx + dy * dy);
                            if (distance < 100 && distance > 0) {
                                const repelForce = 0.02 * (100 - distance) / 100;
                                mol.vx += (dx / distance) * repelForce;
                                mol.vy += (dy / distance) * repelForce;
                            }
                        }
                        // 为碘分子使用特殊颜色
                        const molColors = mol.type === 'iodine' ? 
                            { atom1: mol.color || '#5c2d91', atom2: mol.color || '#5c2d91', bond: 'rgba(92,45,145,0.4)' } : 
                            colors[index];
                        drawMolecule(mol, molColors);
                    });
                    }
                }
                animationId = requestAnimationFrame(animate);
            }
            animate();
        }
        // ======================= 初始化 =======================
        function initSupabase() {
            try {
                const library = window.supabase;
                if (!library || typeof library.createClient !== 'function' || !window.SupabaseRoute) {
                    throw new Error('本地 Supabase SDK 未加载');
                }
                supabase = window.SupabaseRoute.createClient(library, SUPABASE_ANON_KEY);
                // 监听登录状态变化
                supabase.auth.onAuthStateChange(() => {
                    updateAuthUI();
                });
                updateAuthUI();
            } catch(e) {
                supabase = null;
                console.warn('Supabase 云端登录不可用:', e.message);
                updateAuthUI();
            }
        }
        // 触发入场动画
        function triggerEntranceAnimation() {
                // 如果不是月读主题，添加蒸镀动画类
            setTimeout(() => {
                document.body.classList.add('loaded');
            }, 100);
        }
        // 定容燃烧按钮特效
        function initCombustionEffects() {
            function createShockwave(button, isDanger = false) {
                const shockwave = document.createElement('div');
                shockwave.className = 'shockwave';
            // 初始化月读粒子系统
                const isTsukuyomi = document.body.getAttribute('data-theme') === 'tsukuyomi';
                if (isTsukuyomi) {
                    // 月读主题：白光加偏彩光的震荡波
                    shockwave.style.background = 'radial-gradient(circle, rgba(255,255,255,0.6) 0%, var(--tsuki-accent) 30%, var(--tsuki-accent-cyan) 60%, transparent 70%)';
                } else if (isDanger) {
                    // 危险操作：红光震荡波
                    shockwave.style.background = 'radial-gradient(circle, rgba(255,0,0,0.3) 0%, transparent 70%)';
                } else {
                    // 普通主题：白光震荡波
                    shockwave.style.background = 'radial-gradient(circle, rgba(255,255,255,0.4) 0%, transparent 70%)';
                }
                button.appendChild(shockwave);
                // 如果不是月读主题，添加蒸镀动画类
                setTimeout(() => {
                    shockwave.classList.add('active');
                }, 10);
                // 如果不是月读主题，添加蒸镀动画类
                setTimeout(() => {
                    shockwave.remove();
                }, 600);
            }
            function triggerCombustion(button, isDanger = false) {
                // 添加燃烧动画类
                button.classList.add(isDanger ? 'combustion-danger' : 'combustion-active');
                // 创建冲击波
                createShockwave(button, isDanger);
                // 如果不是月读主题，添加蒸镀动画类
                setTimeout(() => {
                    button.classList.remove('combustion-active', 'combustion-danger');
                }, 600);
            }
            // 点击外部关闭下拉菜单
            document.addEventListener('click', (e) => {
                const button = e.target.closest('button');
                if (!button) return;
                // 判断是否为危险操作
                const isDanger = button.classList.contains('logout-btn') || 
                               button.textContent?.includes('退出') ||
                               button.textContent?.includes('注销');
                triggerCombustion(button, isDanger);
            });
        }
        // 初始化认证相关元素
        modal = document.getElementById('authModal');
        modalTitle = document.getElementById('modalTitle');
        loginEmail = document.getElementById('loginEmail');
        loginPassword = document.getElementById('loginPassword');
        authError = document.getElementById('authError');
        switchBtn = document.getElementById('switchAuthBtn');
        submitBtn = document.getElementById('submitAuthBtn');
        closeModalBtn = document.getElementById('closeModalBtn');
        // 绑定模态框按钮
        switchBtn.onclick = () => {
            if (currentAuthMode === 'login') showAuthModal('register');
            else showAuthModal('login');
        };
        submitBtn.onclick = handleAuthSubmit;
        closeModalBtn.onclick = hideAuthModal;
        modal.onclick = (e) => { if (e.target === modal) hideAuthModal(); };
        initSupabase();
        initGameTabs(); // 使用新的游戏标签页系统
        initTheme();
        initMoleculeCanvas();
        triggerEntranceAnimation();
        initCombustionEffects();
        initMusicPlayer();
        initTutorial();
        initVersionBadge();
        preloadThemeBackdrops();
    });

    // ======================= 主题背景预载 =======================
    /* 月读主题的固定背景 effects/tsukuyomi-bg.png 有 3.6MB，平时只写在 CSS 的
       body[data-theme="tsukuyomi"]::before 里 —— 浏览器要等切到月读的那一刻
       才开始下载，于是背景得慢慢渗出来。这里在首屏空闲时先主动拉一次（并解码），
       写进 HTTP/内存缓存；之后切主题只是从缓存里取，几乎瞬间到位。 */
    const THEME_BACKDROPS = ['effects/tsukuyomi-bg.png'];

    function preloadThemeBackdrops() {
        const warm = () => {
            THEME_BACKDROPS.forEach((src) => {
                const img = new Image();
                img.decoding = 'async';
                img.onload = () => {
                    // 解码也提前做完，避免切主题时第一帧掉帧
                    if (typeof img.decode === 'function') img.decode().catch(() => {});
                };
                img.src = src;
            });
        };
        if ('requestIdleCallback' in window) {
            requestIdleCallback(warm, { timeout: 3000 });
        } else {
            setTimeout(warm, 1200);
        }
    }

    // ======================= 版本号徽标 =======================
    /* 版本号规则
       正式版本：[年份].[本年度中型及以上更新次数]
       快照版本：[年份].[本年度中型及以上更新次数]w[本年度 GitHub 推送次数]-[日期 MMDD]
       中型及以上更新每年 4 次，落在 2 月 / 5 月 / 10 月 / 12 月（2 次大型 + 2 次中型）。
       快照版本的前缀指向该快照所属（或即将达成的）那一次中/大型更新。
       例：2026 年 10 月 30 日发布本年度第 3 次中型及以上更新、累计第 110 次推送
           → 26.3w110-1030
       ——每次中/大型更新或推送后，只需改下面这几个数。 */
    /* ⚠️ 提交纪律：每一次 git push 前，必须把 pushCount +1、date 改为当天 MMDD，
       并在同一次提交里一起送出（版本号必须反映"本次推送之后"的累计次数）。 */
    const SITE_VERSION = {
        year: 2026,        // 年份（显示取后两位：26）
        updateIndex: 4,    // 本年度中型及以上更新次数（2月#1 / 5月#2 / 10月#3 / 11月#4）
        pushCount: 220,    // 本年度 GitHub 推送次数（每次提交推送都要 +1）
        date: '1128',      // 最近一次更新日期 MMDD
        snapshot: true     // true = 快照版本（带 w 段与日期）；false = 正式版本
    };

    function buildVersionString(v) {
        const base = String(v.year).slice(-2) + '.' + v.updateIndex;
        return v.snapshot ? base + 'w' + v.pushCount + '-' + v.date : base;
    }

    function initVersionBadge() {
        const badge = document.getElementById('versionBadge');
        const textEl = document.getElementById('versionText');
        const ver = buildVersionString(SITE_VERSION);

        if (textEl) textEl.textContent = ver;

        // 科技主题 HUD 内的版本号同步
        const hud = document.querySelector('.cyber-hud-text');
        if (hud) hud.textContent = 'SYS://IODINE-LAB ' + ver + ' ▮';

        if (!badge) return;
        if (!SITE_VERSION.snapshot) badge.classList.add('is-release');

        const ymd = SITE_VERSION.year + '-' + SITE_VERSION.date.slice(0, 2) + '-' + SITE_VERSION.date.slice(2);
        badge.title = [
            (SITE_VERSION.snapshot ? '快照版本 ' : '正式版本 ') + ver,
            '本年度第 ' + SITE_VERSION.updateIndex + ' 次中型及以上更新',
            SITE_VERSION.snapshot ? '本年度第 ' + SITE_VERSION.pushCount + ' 次 GitHub 推送' : '',
            '更新日期 ' + ymd,
            '点击复制版本号'
        ].filter(Boolean).join('\n');
        badge.setAttribute('aria-label', '版本号 ' + ver + '，点击复制');

        badge.addEventListener('click', () => {
            const done = () => {
                badge.classList.add('copied');
                setTimeout(() => badge.classList.remove('copied'), 1200);
            };
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(ver).then(done).catch(done);
                return;
            }
            const ta = document.createElement('textarea');
            ta.value = ver;
            ta.style.cssText = 'position:fixed;left:-9999px;top:0';
            document.body.appendChild(ta);
            ta.select();
            try { document.execCommand('copy'); } catch (e) { /* 静默降级 */ }
            ta.remove();
            done();
        });
    }

    // ======================= 新手引导 =======================
    const TUTORIAL_STEPS = [
        {
            emoji: '🧪',
            title: '欢迎来到碘队化学游戏工坊！',
            desc: '这里汇集了多款<span class="tutorial-highlight">化学主题</span>的原创小游戏，从古代炼丹到现代塔防，带你用化学的视角探索游戏世界。'
        },
        {
            emoji: '🎮',
            title: '点击游戏卡片即可开始',
            desc: '每个游戏都是一扇通往化学世界的大门。卡片上标有<span class="tutorial-highlight">游戏类型</span>和简介，选一个感兴趣的开始吧！'
        },
        {
            emoji: '🔥',
            title: '新玩家推荐：丹道化学Pro',
            desc: '从<span class="tutorial-highlight">寻龙点穴</span>挖矿开始→<span class="tutorial-highlight">现代实验室</span>提纯→<span class="tutorial-highlight">九鼎神丹</span>炼丹，完整的化学炼金体验等你探索！'
        },
        {
            emoji: '☁️',
            title: '登录后享受更多功能',
            desc: '点击右上角<span class="tutorial-highlight">登录/注册</span>，可开启云存档、全服排行榜、成就系统和在线留言！'
        }
    ];

    function showTutorial(onClose) {
        let currentStep = 0;

        // 先移除已存在的引导遮罩（避免重复）
        const existing = document.querySelector('.tutorial-overlay');
        if (existing) existing.remove();

        const overlay = document.createElement('div');
        overlay.className = 'tutorial-overlay';
        // 内联关键样式，确保不被主题CSS覆盖
        overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.75);z-index:99999;display:flex;justify-content:center;align-items:center;';
        document.body.appendChild(overlay);

        function render() {
            const s = TUTORIAL_STEPS[currentStep];
            const dots = TUTORIAL_STEPS.map(function(_, i) {
                var cls = 'tutorial-dot';
                if (i === currentStep) cls += ' active';
                else if (i < currentStep) cls += ' done';
                return '<span class="' + cls + '"></span>';
            }).join('');

            var isLast = currentStep === TUTORIAL_STEPS.length - 1;

            overlay.innerHTML =
                '<div class="tutorial-dialog" style="background:' + getComputedStyle(document.body).getPropertyValue('--bg-card').trim() + ';border-radius:1.5rem;padding:2rem;max-width:480px;width:90%;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,0.5);border:2px solid ' + getComputedStyle(document.body).getPropertyValue('--accent').trim() + ';color:' + getComputedStyle(document.body).getPropertyValue('--text-primary').trim() + ';">' +
                    '<div class="tutorial-step-indicator">' + dots + '</div>' +
                    '<div class="tutorial-emoji" style="font-size:3.5rem;margin-bottom:0.8rem;">' + s.emoji + '</div>' +
                    '<div class="tutorial-title" style="font-size:1.3rem;font-weight:bold;color:' + getComputedStyle(document.body).getPropertyValue('--accent').trim() + ';margin-bottom:0.6rem;">' + s.title + '</div>' +
                    '<div class="tutorial-desc" style="font-size:0.95rem;color:' + getComputedStyle(document.body).getPropertyValue('--text-secondary').trim() + ';line-height:1.6;margin-bottom:1.5rem;">' + s.desc + '</div>' +
                    '<div class="tutorial-buttons" style="display:flex;gap:0.8rem;justify-content:center;flex-wrap:wrap;">' +
                        '<button class="tutorial-btn ghost" id="tutorialSkip" style="padding:0.7rem 1.8rem;border-radius:2rem;border:1px solid ' + getComputedStyle(document.body).getPropertyValue('--border').trim() + ';background:transparent;color:' + getComputedStyle(document.body).getPropertyValue('--text-secondary').trim() + ';font-size:0.9rem;font-weight:bold;cursor:pointer;">跳过引导</button>' +
                        '<button class="tutorial-btn primary" id="tutorialNext" style="padding:0.7rem 1.8rem;border-radius:2rem;border:none;background:' + getComputedStyle(document.body).getPropertyValue('--accent').trim() + ';color:white;font-size:0.9rem;font-weight:bold;cursor:pointer;">' + (isLast ? '开始探索 🚀' : '下一步 →') + '</button>' +
                    '</div>' +
                '</div>';

            document.getElementById('tutorialSkip').onclick = close;
            document.getElementById('tutorialNext').onclick = function() {
                if (isLast) { close(); }
                else { currentStep++; render(); }
            };
        }

        function close() {
            overlay.style.opacity = '0';
            overlay.style.transition = 'opacity .3s';
            setTimeout(function() { overlay.remove(); }, 300);
            if (onClose) onClose();
        }

        overlay.onclick = function(e) { if (e.target === overlay) close(); };
        render();
    }

    // ======================= 卡片hover粒子迸发 =======================
    function spawnCardParticles(card, cx, cy) {
        const rect = card.getBoundingClientRect();
        const colors = ['#facc15','#f59e0b','#ef4444','#3b82f6','#22c55e','#a855f7','#e04090'];
        const count = 5 + Math.floor(Math.random() * 4);
        for (let i = 0; i < count; i++) {
            const p = document.createElement('div');
            p.className = 'card-particle';
            const size = 3 + Math.random() * 5;
            const angle = Math.random() * Math.PI * 2;
            const dist = 20 + Math.random() * 60;
            const dx = Math.cos(angle) * dist;
            const dy = Math.sin(angle) * dist;
            const color = colors[Math.floor(Math.random() * colors.length)];
            p.style.cssText = 'position:fixed;pointer-events:none;z-index:9999;border-radius:50%;' +
                'width:' + size + 'px;height:' + size + 'px;background:' + color + ';' +
                'left:' + (cx - size/2) + 'px;top:' + (cy - size/2) + 'px;' +
                'opacity:1;transition:all .6s cubic-bezier(0,1,0.5,1);';
            document.body.appendChild(p);
            requestAnimationFrame(function() {
                p.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
                p.style.opacity = '0';
            });
            setTimeout(function() { p.remove(); }, 650);
        }
    }

    function initTutorial() {
        const TUTORIAL_KEY = 'iodine_tutorial_done';

        // 绑定手动触发按钮（始终可用）
        const triggerBtn = document.getElementById('tutorialTriggerBtn');
        if (triggerBtn) {
            triggerBtn.onclick = () => showTutorial(null);
        }

        // 首次访问自动弹出
        if (localStorage.getItem(TUTORIAL_KEY)) return;
        showTutorial(() => localStorage.setItem(TUTORIAL_KEY, '1'));
    }
