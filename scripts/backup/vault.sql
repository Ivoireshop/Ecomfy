-- Secrets du Vault en clair : lus par scripts/backup/secrets.mjs, qui les chiffre sans les écrire en clair.
select name, description, decrypted_secret as secret from vault.decrypted_secrets order by name;
