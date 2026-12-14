-- Le portefeuille est en XOF, mais request_wallet_withdrawal_atomic (appelable directement par le marchand) enregistre la
-- devise reçue en paramètre : un montant débité en XOF pouvait être demandé, puis versé, dans une autre devise.
-- NOT VALID : les lignes existantes ne sont pas contrôlées ; toute nouvelle écriture l'est. Idempotente.
ALTER TABLE public.withdrawal_requests DROP CONSTRAINT IF EXISTS withdrawal_requests_currency_xof;
ALTER TABLE public.withdrawal_requests
  ADD CONSTRAINT withdrawal_requests_currency_xof CHECK (currency = 'XOF') NOT VALID;
