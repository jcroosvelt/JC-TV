-- Photo de profil : petite image (JPEG/PNG/WebP, ≤ ~150 Ko) stockée par église dans l'adhésion, donc soumise à l'isolation par church_id.
ALTER TABLE memberships ADD COLUMN avatar text CHECK (avatar IS NULL OR (length(avatar) <= 200000 AND avatar ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$'));
