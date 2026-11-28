<?php
/**
 * Copiez ce fichier en "ovh_config.php" (même dossier que ovh_sync.php) sur votre hébergement OVH.
 * Ne versionnez jamais ovh_config.php.
 *
 * La clé doit être longue et aléatoire (16 caractères minimum) et identique à la variable
 * d'environnement OVH_SYNC_KEY du serveur Node. Exemple pour en générer une :
 *   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
 */
return [
    'key' => 'REMPLACEZ_PAR_UNE_CLE_LONGUE_ET_ALEATOIRE',
];
