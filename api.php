<?php
header('Content-Type: application/json');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('Expires: 0');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, X-Session-Token');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$baseDir = __DIR__;
$dataDir = $baseDir . '/data';
if (!is_dir($dataDir)) {
    mkdir($dataDir, 0777, true);
}

$usersFile = $dataDir . '/users.json';
$sessionsFile = $dataDir . '/sessions.json';

// Helper: Load Users
function loadUsers() {
    global $usersFile;
    if (file_exists($usersFile)) {
        $data = json_decode(file_get_contents($usersFile), true);
        if (is_array($data)) return $data;
    }
    return [];
}

// Helper: Save Users
function saveUsers($users) {
    global $usersFile;
    file_put_contents($usersFile, json_encode($users, JSON_PRETTY_PRINT), LOCK_EX);
}

// Helper: Load Sessions
function loadSessions() {
    global $sessionsFile;
    if (file_exists($sessionsFile)) {
        $data = json_decode(file_get_contents($sessionsFile), true);
        if (is_array($data)) return $data;
    }
    return [];
}

// Helper: Save Sessions (pruning expired sessions > 30 days)
function saveSessions($sessions) {
    global $sessionsFile;
    $cutoff = time() - (30 * 86400);
    foreach ($sessions as $tok => $sess) {
        $created = isset($sess['createdAt']) ? strtotime($sess['createdAt']) : false;
        if ($created !== false && $created < $cutoff) {
            unset($sessions[$tok]);
        }
    }
    file_put_contents($sessionsFile, json_encode($sessions, JSON_PRETTY_PRINT), LOCK_EX);
}

// Resolve Current User Context
function getAuthContext() {
    $token = $_SERVER['HTTP_X_SESSION_TOKEN'] ?? $_GET['token'] ?? null;
    $token = is_string($token) ? trim($token) : '';
    if ($token !== '') {
        $sessions = loadSessions();
        if (isset($sessions[$token]) && !empty($sessions[$token]['dir'])) {
            $sess = $sessions[$token];
            $safeDir = basename($sess['dir']);
            $uDir = __DIR__ . '/data/' . $safeDir;
            if (is_dir($uDir)) {
                return [
                    'isDemo' => false,
                    'invalidToken' => false,
                    'email' => $sess['email'],
                    'name' => $sess['name'],
                    'dir' => $uDir,
                    'token' => $token
                ];
            }
        }
        // Token was provided but is invalid/expired
        $demoDir = __DIR__ . '/data/usr_demo';
        if (!is_dir($demoDir)) {
            mkdir($demoDir, 0777, true);
        }
        return [
            'isDemo' => true,
            'invalidToken' => true,
            'email' => 'demo@guest.com',
            'name' => 'Demo',
            'dir' => $demoDir,
            'token' => null
        ];
    }
    // Default to Demo Mode (no token provided)
    $demoDir = __DIR__ . '/data/usr_demo';
    if (!is_dir($demoDir)) {
        mkdir($demoDir, 0777, true);
    }
    return [
        'isDemo' => true,
        'invalidToken' => false,
        'email' => 'demo@guest.com',
        'name' => 'Demo',
        'dir' => $demoDir,
        'token' => null
    ];
}

$auth = getAuthContext();
$userDir = $auth['dir'];
$pagesFile = $userDir . '/pages.json';

function getPageDataFile($uDir, $pageId) {
    $cleanId = preg_replace('/[^a-zA-Z0-9_-]/', '', $pageId);
    return $uDir . '/data_' . $cleanId . '.json';
}

function loadPagesForDir($uDir) {
    $pFile = $uDir . '/pages.json';
    if (file_exists($pFile)) {
        $content = json_decode(file_get_contents($pFile), true);
        if ($content && isset($content['pages']) && is_array($content['pages']) && count($content['pages']) > 0) {
            return $content['pages'];
        }
    }
    $default = [['id' => 'default', 'name' => 'Main Expenses', 'createdAt' => date('c')]];
    file_put_contents($pFile, json_encode(['pages' => $default], JSON_PRETTY_PRINT));
    return $default;
}

function savePagesForDir($uDir, $pages) {
    $pFile = $uDir . '/pages.json';
    file_put_contents($pFile, json_encode(['pages' => $pages], JSON_PRETTY_PRINT), LOCK_EX);
}

function defaultPageData() {
    return ['expenses' => [], 'settings' => ['isBDT' => true, 'exchangeRate' => 130]];
}

function defaultCategories() {
    return [
        'General',
        'Food & Dining',
        'Shopping',
        'Bills & Utilities',
        'Transport',
        'Entertainment',
        'Health',
        'Business',
        'Personal'
    ];
}

function loadCategoriesForDir($uDir) {
    $cFile = $uDir . '/categories.json';
    if (file_exists($cFile)) {
        $content = json_decode(file_get_contents($cFile), true);
        if ($content && isset($content['categories']) && is_array($content['categories']) && count($content['categories']) > 0) {
            return array_values(array_unique(array_filter(array_map('trim', $content['categories']))));
        }
    }
    $defaults = defaultCategories();
    file_put_contents($cFile, json_encode(['categories' => $defaults], JSON_PRETTY_PRINT), LOCK_EX);
    return $defaults;
}

function saveCategoriesForDir($uDir, $categories) {
    $cFile = $uDir . '/categories.json';
    $clean = array_values(array_unique(array_filter(array_map('trim', $categories))));
    if (!in_array('General', $clean, true)) {
        array_unshift($clean, 'General');
    }
    file_put_contents($cFile, json_encode(['categories' => $clean], JSON_PRETTY_PRINT), LOCK_EX);
    return $clean;
}

$action = $_GET['action'] ?? null;
$pageId = $_GET['page'] ?? null;

// Helper: Simple IP-based rate limiter for auth endpoints
function enforceRateLimit($bucket, $maxAttempts = 15, $windowSeconds = 600) {
    global $dataDir;
    $rlFile = $dataDir . '/ratelimit.json';
    $ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
    $key = $bucket . '|' . sha1($ip);
    $now = time();

    $data = [];
    if (file_exists($rlFile)) {
        $decoded = json_decode(file_get_contents($rlFile), true);
        if (is_array($decoded)) $data = $decoded;
    }

    // Prune expired buckets
    foreach ($data as $k => $entry) {
        if (!isset($entry['resetAt']) || $entry['resetAt'] <= $now) {
            unset($data[$k]);
        }
    }

    if (!isset($data[$key])) {
        $data[$key] = ['count' => 1, 'resetAt' => $now + $windowSeconds];
    } else {
        $data[$key]['count']++;
    }

    file_put_contents($rlFile, json_encode($data), LOCK_EX);

    if ($data[$key]['count'] > $maxAttempts) {
        http_response_code(429);
        echo json_encode(['success' => false, 'error' => 'Too many attempts. Please try again in a few minutes.']);
        exit;
    }
}

// Helper: Read & cap POST body (max 1 MB)
function readJsonBody($maxBytes = 1048576) {
    $raw = file_get_contents('php://input', false, null, 0, $maxBytes + 1);
    if ($raw !== false && strlen($raw) > $maxBytes) {
        http_response_code(413);
        echo json_encode(['error' => 'Payload too large (max 1 MB).']);
        exit;
    }
    return json_decode($raw ?: '', true);
}

// ============================================================================
// AUTHENTICATION API
// ============================================================================

// 1. Current User Status (GET api.php?action=me)
if ($_SERVER['REQUEST_METHOD'] === 'GET' && $action === 'me') {
    echo json_encode([
        'loggedIn' => !$auth['isDemo'],
        'sessionInvalid' => !empty($auth['invalidToken']),
        'user' => [
            'name' => $auth['name'],
            'email' => $auth['email'],
            'isDemo' => $auth['isDemo']
        ]
    ]);
    exit;
}

// 2. Sign In (POST api.php?action=login)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && $action === 'login') {
    enforceRateLimit('login', 15, 600);
    $input = readJsonBody() ?? [];
    $email = strtolower(trim($input['email'] ?? ''));
    $password = (string)($input['password'] ?? '');

    $users = loadUsers();

    if ($email !== '' && isset($users[$email])) {
        $storedPassword = (string)($users[$email]['password'] ?? '');
        $isHashed = str_starts_with($storedPassword, '$2y$') || str_starts_with($storedPassword, '$argon2');
        $passwordOk = $isHashed
            ? password_verify($password, $storedPassword)
            : hash_equals($storedPassword, $password);

        if ($passwordOk) {
            // Upgrade legacy plaintext password to secure hash
            if (!$isHashed) {
                $users[$email]['password'] = password_hash($password, PASSWORD_DEFAULT);
                saveUsers($users);
            }

            $token = bin2hex(random_bytes(24));
            $sessions = loadSessions();
            $sessions[$token] = [
                'email' => $email,
                'name' => $users[$email]['name'],
                'dir' => $users[$email]['dir'],
                'createdAt' => date('c')
            ];
            saveSessions($sessions);

            echo json_encode([
                'success' => true,
                'token' => $token,
                'user' => [
                    'name' => $users[$email]['name'],
                    'email' => $email,
                    'isDemo' => false
                ]
            ]);
            exit;
        }
    }

    http_response_code(401);
    echo json_encode(['success' => false, 'error' => 'Invalid email or password.']);
    exit;
}

// 3. Sign Up / Create Dummy Profile (POST api.php?action=signup)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && $action === 'signup') {
    enforceRateLimit('signup', 10, 600);
    $input = readJsonBody() ?? [];
    $email = strtolower(trim($input['email'] ?? ''));
    $password = (string)($input['password'] ?? '');
    $name = trim($input['name'] ?? '');

    if ($email === '' || $password === '') {
        http_response_code(400);
        echo json_encode(['success' => false, 'error' => 'Email and password are required.']);
        exit;
    }
    if (strlen($email) > 120 || mb_strlen($name) > 60) {
        http_response_code(400);
        echo json_encode(['success' => false, 'error' => 'Email or display name is too long.']);
        exit;
    }
    if (strlen($password) < 6) {
        http_response_code(400);
        echo json_encode(['success' => false, 'error' => 'Password must be at least 6 characters.']);
        exit;
    }

    $users = loadUsers();
    if (isset($users[$email])) {
        http_response_code(409);
        echo json_encode(['success' => false, 'error' => 'A profile with this email already exists. Please sign in.']);
        exit;
    }

    // Generate isolated user partition
    $safeName = preg_replace('/[^a-zA-Z0-9]+/', '', explode('@', $email)[0]);
    if ($safeName === '') $safeName = 'user';
    $dirName = 'usr_' . substr($safeName, 0, 10) . '_' . substr(md5($email . microtime()), 0, 8);
    $newUserDir = $dataDir . '/' . $dirName;
    if (!is_dir($newUserDir)) {
        mkdir($newUserDir, 0777, true);
    }

    // Initialize clean workspace for new profile
    $initPages = [['id' => 'default', 'name' => 'Main Expenses', 'createdAt' => date('c')]];
    file_put_contents($newUserDir . '/pages.json', json_encode(['pages' => $initPages], JSON_PRETTY_PRINT));
    file_put_contents($newUserDir . '/data_default.json', json_encode(defaultPageData(), JSON_PRETTY_PRINT));

    $displayName = $name !== '' ? $name : ucfirst($safeName);
    $users[$email] = [
        'password' => password_hash($password, PASSWORD_DEFAULT),
        'name' => $displayName,
        'dir' => $dirName
    ];
    saveUsers($users);

    $token = bin2hex(random_bytes(24));
    $sessions = loadSessions();
    $sessions[$token] = [
        'email' => $email,
        'name' => $displayName,
        'dir' => $dirName,
        'createdAt' => date('c')
    ];
    saveSessions($sessions);

    echo json_encode([
        'success' => true,
        'token' => $token,
        'user' => [
            'name' => $displayName,
            'email' => $email,
            'isDemo' => false
        ]
    ]);
    exit;
}

// 4. Log Out (POST api.php?action=logout)
if ($_SERVER['REQUEST_METHOD'] === 'POST' && $action === 'logout') {
    $token = $_SERVER['HTTP_X_SESSION_TOKEN'] ?? $_GET['token'] ?? null;
    if ($token) {
        $sessions = loadSessions();
        if (isset($sessions[$token])) {
            unset($sessions[$token]);
            saveSessions($sessions);
        }
    }
    echo json_encode(['success' => true, 'isDemo' => true]);
    exit;
}

// ============================================================================
// DATA & WORKSPACE OPERATIONS (Sandboxed to $userDir)
// ============================================================================

// Reject requests that present an expired/invalid session token instead of
// silently reading or writing Demo data.
if (!empty($auth['invalidToken'])) {
    http_response_code(401);
    echo json_encode(['error' => 'Session expired or invalid', 'sessionInvalid' => true]);
    exit;
}

// 5. GET Expenses & Settings
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $pages = loadPagesForDir($userDir);
    if (!$pageId) {
        $pageId = $pages[0]['id'] ?? 'default';
    }

    if ($action === 'pages') {
        echo json_encode(['pages' => $pages, 'user' => ['name' => $auth['name'], 'email' => $auth['email'], 'isDemo' => $auth['isDemo']]]);
        exit;
    }

    $dataFile = getPageDataFile($userDir, $pageId);
    $data = defaultPageData();
    if (file_exists($dataFile)) {
        $raw = json_decode(file_get_contents($dataFile), true);
        if (is_array($raw)) $data = $raw;
    } else {
        // If specific requested file not found, try first available page
        $firstPageId = $pages[0]['id'] ?? 'default';
        $fallbackFile = getPageDataFile($userDir, $firstPageId);
        if (file_exists($fallbackFile)) {
            $raw = json_decode(file_get_contents($fallbackFile), true);
            if (is_array($raw)) {
                $data = $raw;
                $pageId = $firstPageId;
            }
        }
    }

    $data['pages'] = $pages;
    $data['categories'] = loadCategoriesForDir($userDir);
    $data['currentPageId'] = $pageId;
    $data['user'] = [
        'name' => $auth['name'],
        'email' => $auth['email'],
        'isDemo' => $auth['isDemo']
    ];
    echo json_encode($data);
    exit;
}

// 6. POST Operations (Sandboxed to $userDir; Demo mode is read-only on server)
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!empty($auth['isDemo'])) {
        echo json_encode(['success' => true, 'demoLocalOnly' => true]);
        exit;
    }
    $input = readJsonBody();

    if ($action === 'create_page') {
        $name = trim($input['name'] ?? '');
        if ($name === '') {
            http_response_code(400);
            echo json_encode(['error' => 'Page name is required']);
            exit;
        }
        $pages = loadPagesForDir($userDir);
        $id = strtolower(preg_replace('/[^a-zA-Z0-9]+/', '', $name)) . '_' . uniqid();
        $pages[] = ['id' => $id, 'name' => $name, 'createdAt' => date('c')];
        savePagesForDir($userDir, $pages);
        file_put_contents(getPageDataFile($userDir, $id), json_encode(defaultPageData(), JSON_PRETTY_PRINT), LOCK_EX);
        echo json_encode(['success' => true, 'pages' => $pages]);
        exit;
    }

    if ($action === 'delete_page') {
        $id = $input['pageId'] ?? '';
        if ($id === 'default') {
            http_response_code(400);
            echo json_encode(['error' => 'Cannot delete the default page']);
            exit;
        }
        $pages = loadPagesForDir($userDir);
        if (count($pages) <= 1) {
            http_response_code(400);
            echo json_encode(['error' => 'Cannot delete the only remaining page']);
            exit;
        }
        $pages = array_values(array_filter($pages, fn($p) => $p['id'] !== $id));
        savePagesForDir($userDir, $pages);
        $df = getPageDataFile($userDir, $id);
        if (file_exists($df)) unlink($df);
        echo json_encode(['success' => true, 'pages' => $pages]);
        exit;
    }

    if ($action === 'rename_page') {
        $id = $input['pageId'] ?? '';
        $name = trim($input['name'] ?? '');
        if (!$name) {
            http_response_code(400);
            echo json_encode(['error' => 'Name is required']);
            exit;
        }
        $pages = loadPagesForDir($userDir);
        foreach ($pages as &$p) {
            if ($p['id'] === $id) { $p['name'] = $name; break; }
        }
        savePagesForDir($userDir, $pages);
        echo json_encode(['success' => true, 'pages' => $pages]);
        exit;
    }

    if ($action === 'add_category') {
        $name = trim($input['name'] ?? '');
        if ($name === '') {
            http_response_code(400);
            echo json_encode(['error' => 'Category name is required']);
            exit;
        }
        $name = mb_substr($name, 0, 40);
        $categories = loadCategoriesForDir($userDir);
        foreach ($categories as $existing) {
            if (strcasecmp($existing, $name) === 0) {
                http_response_code(409);
                echo json_encode(['error' => 'Category already exists', 'categories' => $categories]);
                exit;
            }
        }
        $categories[] = $name;
        $categories = saveCategoriesForDir($userDir, $categories);
        echo json_encode(['success' => true, 'categories' => $categories]);
        exit;
    }

    if ($action === 'delete_category') {
        $name = trim($input['name'] ?? '');
        if ($name === '' || strcasecmp($name, 'General') === 0) {
            http_response_code(400);
            echo json_encode(['error' => 'Cannot delete the General category']);
            exit;
        }
        $categories = loadCategoriesForDir($userDir);
        $categories = array_values(array_filter($categories, fn($c) => strcasecmp($c, $name) !== 0));
        $categories = saveCategoriesForDir($userDir, $categories);
        echo json_encode(['success' => true, 'categories' => $categories]);
        exit;
    }

    // Save page data
    if ($input === null || !isset($input['expenses']) || !is_array($input['expenses'])) {
        http_response_code(400);
        echo json_encode(['error' => 'Invalid data']);
        exit;
    }
    if (count($input['expenses']) > 5000) {
        http_response_code(413);
        echo json_encode(['error' => 'Maximum 5000 expenses per page exceeded.']);
        exit;
    }
    $pages = loadPagesForDir($userDir);
    $validIds = array_column($pages, 'id');
    if (!$pageId || !in_array($pageId, $validIds, true)) {
        $pageId = $pages[0]['id'] ?? 'default';
    }
    $input['pages'] = $pages;
    file_put_contents(getPageDataFile($userDir, $pageId), json_encode($input, JSON_PRETTY_PRINT), LOCK_EX);
    echo json_encode(['success' => true]);
    exit;
}

http_response_code(405);
echo json_encode(['error' => 'Method not allowed']);
