-- Migration: Extension des notifications push (Commentaires, Nouvelles citations, Nouveaux livres)
-- Date: 2026-12-20

-- 1. Ajouter les nouvelles colonnes de préférences à la table Profile
ALTER TABLE public."Profile" ADD COLUMN IF NOT EXISTS "notifyOnComment" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE public."Profile" ADD COLUMN IF NOT EXISTS "notifyOnNewQuote" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE public."Profile" ADD COLUMN IF NOT EXISTS "notifyOnNewBook" BOOLEAN NOT NULL DEFAULT true;

-- 2. Fonction helper pour envoyer une notification push via Expo (pg_net)
CREATE OR REPLACE FUNCTION public.send_expo_push_notification(
  p_token text,
  p_title text,
  p_body text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
BEGIN
  IF p_token IS NOT NULL AND p_token <> '' THEN
    BEGIN
      PERFORM net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        headers := '{"Content-Type": "application/json", "Accept": "application/json"}'::jsonb,
        body := json_build_object(
          'to', p_token,
          'title', p_title,
          'body', p_body,
          'sound', 'default'
        )::jsonb
      );
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'Push notification failed to enqueue: %', SQLERRM;
    END;
  END IF;
END;
$function$;

-- 3. Mettre à jour la fonction de déclenchement pour gérer UserFollow, Like, Comment, Quote et Book
CREATE OR REPLACE FUNCTION public.handle_notification_on_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $function$
DECLARE
  v_target_user_id uuid;
  v_sender_name text;
  v_notification_title text;
  v_notification_body text;
  v_recipient_token text;
  v_notify_enabled boolean := true;
  v_follower RECORD;
BEGIN
  IF TG_TABLE_NAME = 'UserFollow' THEN
    v_target_user_id := NEW."followingId";

    SELECT "notifyOnFollow", "expoPushToken"
      INTO v_notify_enabled, v_recipient_token
    FROM public."Profile"
    WHERE id = v_target_user_id;

    IF NOT COALESCE(v_notify_enabled, true) THEN
      RETURN NEW;
    END IF;

    SELECT COALESCE(name, username) INTO v_sender_name
    FROM public."Profile"
    WHERE id = NEW."followerId";

    v_notification_title := 'Nouveau follower !';
    v_notification_body := COALESCE(v_sender_name, 'Quelqu''un') || ' s''est abonné à votre profil.';
    PERFORM public.send_expo_push_notification(v_recipient_token, v_notification_title, v_notification_body);

  ELSIF TG_TABLE_NAME = 'Like' THEN
    SELECT "userId" INTO v_target_user_id
    FROM public."Quote"
    WHERE id = NEW."quoteId";

    IF v_target_user_id IS NULL OR v_target_user_id = NEW."userId" THEN
      RETURN NEW;
    END IF;

    SELECT "notifyOnLike", "expoPushToken"
      INTO v_notify_enabled, v_recipient_token
    FROM public."Profile"
    WHERE id = v_target_user_id;

    IF NOT COALESCE(v_notify_enabled, true) THEN
      RETURN NEW;
    END IF;

    SELECT COALESCE(name, username) INTO v_sender_name
    FROM public."Profile"
    WHERE id = NEW."userId";

    v_notification_title := 'Citation aimée';
    v_notification_body := COALESCE(v_sender_name, 'Quelqu''un') || ' a aimé votre citation.';
    PERFORM public.send_expo_push_notification(v_recipient_token, v_notification_title, v_notification_body);

  ELSIF TG_TABLE_NAME = 'Comment' THEN
    SELECT "userId" INTO v_target_user_id
    FROM public."Quote"
    WHERE id = NEW."quoteId";

    IF v_target_user_id IS NULL OR v_target_user_id = NEW."userId" THEN
      RETURN NEW;
    END IF;

    SELECT "notifyOnComment", "expoPushToken"
      INTO v_notify_enabled, v_recipient_token
    FROM public."Profile"
    WHERE id = v_target_user_id;

    IF NOT COALESCE(v_notify_enabled, true) THEN
      RETURN NEW;
    END IF;

    SELECT COALESCE(name, username) INTO v_sender_name
    FROM public."Profile"
    WHERE id = NEW."userId";

    v_notification_title := 'Nouveau commentaire';
    v_notification_body := COALESCE(v_sender_name, 'Quelqu''un') || ' a commenté votre citation.';
    PERFORM public.send_expo_push_notification(v_recipient_token, v_notification_title, v_notification_body);

  ELSIF TG_TABLE_NAME = 'Quote' THEN
    -- Uniquement pour les citations publiques
    IF COALESCE(NEW."isPublic", false) = false THEN
      RETURN NEW;
    END IF;

    SELECT COALESCE(name, username) INTO v_sender_name
    FROM public."Profile"
    WHERE id = NEW."userId";

    v_notification_title := 'Nouvelle citation';
    v_notification_body := COALESCE(v_sender_name, 'Un utilisateur suivi') || ' a publié une nouvelle citation.';

    FOR v_follower IN
      SELECT p."expoPushToken"
      FROM public."UserFollow" uf
      JOIN public."Profile" p ON p.id = uf."followerId"
      WHERE uf."followingId" = NEW."userId"
        AND COALESCE(p."notifyOnNewQuote", true) = true
        AND p."expoPushToken" IS NOT NULL
        AND p."expoPushToken" <> ''
    LOOP
      PERFORM public.send_expo_push_notification(v_follower."expoPushToken", v_notification_title, v_notification_body);
    END LOOP;

  ELSIF TG_TABLE_NAME = 'Book' THEN
    SELECT COALESCE(name, username) INTO v_sender_name
    FROM public."Profile"
    WHERE id = NEW."userId";

    v_notification_title := 'Nouveau livre';
    v_notification_body := COALESCE(v_sender_name, 'Un utilisateur suivi') || ' a publié un nouveau livre.';

    FOR v_follower IN
      SELECT p."expoPushToken"
      FROM public."UserFollow" uf
      JOIN public."Profile" p ON p.id = uf."followerId"
      WHERE uf."followingId" = NEW."userId"
        AND COALESCE(p."notifyOnNewBook", true) = true
        AND p."expoPushToken" IS NOT NULL
        AND p."expoPushToken" <> ''
    LOOP
      PERFORM public.send_expo_push_notification(v_follower."expoPushToken", v_notification_title, v_notification_body);
    END LOOP;
  END IF;

  RETURN NEW;
END;
$function$;

-- 4. Associer les nouveaux déclencheurs (triggers)
DO $$
BEGIN
  IF to_regclass('public."Comment"') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_notification_comment ON public."Comment";
    CREATE TRIGGER trg_notification_comment
    AFTER INSERT ON public."Comment"
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_notification_on_insert();
  END IF;

  IF to_regclass('public."Quote"') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_notification_new_quote ON public."Quote";
    CREATE TRIGGER trg_notification_new_quote
    AFTER INSERT ON public."Quote"
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_notification_on_insert();
  END IF;

  IF to_regclass('public."Book"') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_notification_new_book ON public."Book";
    CREATE TRIGGER trg_notification_new_book
    AFTER INSERT ON public."Book"
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_notification_on_insert();
  END IF;
END $$;

