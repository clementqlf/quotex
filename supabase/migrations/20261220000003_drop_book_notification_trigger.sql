-- Drop the broken notification trigger on "Book" (table "Book" has no "userId" column)
DO $$
BEGIN
  IF to_regclass('public."Book"') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_notification_new_book ON public."Book";
  END IF;
END;
$$;

