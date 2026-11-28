<?php
/**
 * OVH Sync Bridge pour Render.com
 * Déployez ce fichier sur votre hébergement OVH, par ex: https://votre-site.com/ovh_sync.php
 * Copiez ovh_config.example.php en ovh_config.php au même endroit et mettez-y votre clé secrète
 * (la même valeur que la variable d'environnement OVH_SYNC_KEY du serveur Node).
 */

// Aucun en-tête CORS : seul le serveur Node appelle ce script (jamais le navigateur).
header('Content-Type: application/json');
header('X-Content-Type-Options: nosniff');

// La clé secrète vit dans ovh_config.php (non versionné), à côté de ce fichier.
// Voir ovh_config.example.php.
$configFile = __DIR__ . '/ovh_config.php';
$config = is_file($configFile) ? require $configFile : null;
$secretKey = is_array($config) ? (string) ($config['key'] ?? '') : '';
if (strlen($secretKey) < 16) {
    http_response_code(500);
    echo json_encode(["error" => "ovh_config.php manquant ou clé trop courte (16 caractères minimum)."]);
    exit;
}

$action = $_GET['action'] ?? '';

// Clé exigée pour TOUTES les actions, transmise par en-tête (jamais dans l'URL).
$providedKey = $_SERVER['HTTP_X_SYNC_KEY'] ?? '';
if (!is_string($providedKey) || !hash_equals($secretKey, $providedKey)) {
    http_response_code(403);
    echo json_encode(["error" => "Clé secrète invalide."]);
    exit;
}

$stateDir = __DIR__ . '/state';
$uploadsDir = __DIR__ . '/uploads';
$stateFile = $stateDir . '/state.json';

// Création des dossiers si inexistants
if (!is_dir($stateDir))
    mkdir($stateDir, 0755, true);
if (!is_dir($uploadsDir))
    mkdir($uploadsDir, 0755, true);

// state/ : aucun accès web direct (state.json contient les routines).
if (!is_file($stateDir . '/.htaccess'))
    file_put_contents($stateDir . '/.htaccess', "Require all denied\n");
// uploads/ : ne jamais servir ni exécuter de script.
if (!is_file($uploadsDir . '/.htaccess'))
    file_put_contents(
        $uploadsDir . '/.htaccess',
        "<FilesMatch \"\\.(?i:php\\d?|phtml|phar|pht|cgi|pl|py|sh|htaccess)$\">\n    Require all denied\n</FilesMatch>\n"
    );

// 1. OBTENIR L'ETAT (GET)
// Render appelle ceci au réveil pour restaurer sa mémoire.
if ($action === 'getstate') {
    if (file_exists($stateFile)) {
        echo file_get_contents($stateFile);
    } else {
        echo json_encode(["status" => "empty"]);
    }
    exit;
}

// 2. SAUVEGARDER L'ETAT (POST json)
// Render appelle ceci quand l'Admin change une configuration.
if ($action === 'savestate') {
    $json = file_get_contents('php://input');
    $data = json_decode($json, true);

    if ($data !== null) {
        file_put_contents($stateFile, json_encode($data, JSON_PRETTY_PRINT));
        echo json_encode(["status" => "success", "message" => "Etat sauvegardé sur OVH"]);
    } else {
        http_response_code(400);
        echo json_encode(["error" => "Format JSON invalide"]);
    }
    exit;
}

// 3. UPLOADER UNE IMAGE (POST multipart/form-data)
// L'interface Admin appelle ceci pour stocker un logo.
if ($action === 'upload') {
    if (!isset($_FILES['image']) || $_FILES['image']['error'] !== UPLOAD_ERR_OK) {
        http_response_code(400);
        echo json_encode(["error" => "Aucun fichier ou erreur d'upload."]);
        exit;
    }

    $file = $_FILES['image'];
    $ext = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION));

    // Liste blanche stricte : extension -> famille MIME attendue
    $allowed = [
        'jpg' => 'image', 'jpeg' => 'image', 'png' => 'image', 'gif' => 'image', 'webp' => 'image',
        'mp3' => 'audio', 'wav' => 'audio', 'm4a' => 'audio', 'ogg' => 'audio', 'aac' => 'audio',
        'mp4' => 'video', 'webm' => 'video', 'mov' => 'video', 'm4v' => 'video',
    ];
    if (!isset($allowed[$ext])) {
        http_response_code(415);
        echo json_encode(["error" => "Extension non autorisée."]);
        exit;
    }

    // Vérification du contenu réel (pas seulement du nom)
    if (class_exists('finfo')) {
        $mime = (string) (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
        $family = explode('/', $mime)[0];
        $isMedia = in_array($family, ['image', 'audio', 'video'], true) || $mime === 'application/ogg';
        if (!$isMedia || ($allowed[$ext] === 'image' && $family !== 'image')) {
            http_response_code(415);
            echo json_encode(["error" => "Contenu du fichier non autorisé."]);
            exit;
        }
    }

    // Nom aléatoire généré ici : le nom fourni n'est jamais utilisé.
    $filename = 'media_' . time() . '_' . bin2hex(random_bytes(8)) . '.' . $ext;
    $targetPath = $uploadsDir . '/' . $filename;

    if (move_uploaded_file($file['tmp_name'], $targetPath)) {
        // Construire l'URL absolue renvoyée au frontend
        $protocol = isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] === 'on' ? "https" : "http";
        $host = $_SERVER['HTTP_HOST'];
        $uri = rtrim(dirname($_SERVER['REQUEST_URI']), '/');
        $fileUrl = $protocol . "://" . $host . $uri . "/uploads/" . $filename;

        echo json_encode([
            "status" => "success",
            "url" => $fileUrl,
            "filename" => $filename
        ]);
    } else {
        http_response_code(500);
        echo json_encode(["error" => "Erreur lors du déplacement du fichier."]);
    }
    exit;
}

// 4. SUPPRIMER UNE IMAGE (POST)
// Appelée avant un nouvel upload pour ne pas accumuler de fichiers inutiles
if ($action === 'delete') {
    $filename = $_GET['file'] ?? '';
    // Sécurité basique pour empêcher de remonter l'arborescence (ex: ../../etc/passwd)
    if ($filename && preg_match('/^[a-zA-Z0-9_\-]+\.[a-z0-9]+$/', $filename)) {
        $targetPath = $uploadsDir . '/' . $filename;
        if (file_exists($targetPath) && is_file($targetPath)) {
            unlink($targetPath);
            echo json_encode(["status" => "success", "message" => "Fichier supprimé"]);
            exit;
        }
    }
    http_response_code(404);
    echo json_encode(["error" => "Fichier introuvable ou invalide"]);
    exit;
}

// Action inconnue
http_response_code(404);
echo json_encode(["error" => "Action non reconnue."]);
