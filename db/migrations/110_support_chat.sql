-- 110_support_chat.sql — Direct support chat (user <-> admin). ADDITIVE ONLY.
-- Run FIRST in Supabase SQL Editor, then deploy app code.
-- User access: RLS owner/active-staff (same convention as 062/108).
-- Admin access: SECURITY DEFINER RPCs gated by admin_verify_token (master
-- token, transitional until per-person admin lands). No anon access.
-- Rollback: DROP TABLE support_messages, support_tickets CASCADE;
--           DROP FUNCTION admin_support_list(text,text), admin_support_messages(text,uuid),
--             admin_support_reply(text,uuid,text,text), admin_support_set_status(text,uuid,text,text),
--             admin_support_unread(text), sbp_support_on_message();
BEGIN;

CREATE TABLE IF NOT EXISTS support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  created_by uuid,
  subject text NOT NULL CHECK (length(trim(subject)) BETWEEN 3 AND 160),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','pending','closed')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  user_unread int NOT NULL DEFAULT 0 CHECK (user_unread >= 0),
  admin_unread int NOT NULL DEFAULT 0 CHECK (admin_unread >= 0),
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, id)
);
CREATE TABLE IF NOT EXISTS support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL,
  shop_id uuid NOT NULL,
  sender_type text NOT NULL CHECK (sender_type IN ('user','admin')),
  sender_id uuid,
  body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 4000),
  attachment_url text CHECK (attachment_url IS NULL OR attachment_url ~ '^https://'),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (shop_id, ticket_id) REFERENCES support_tickets(shop_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_support_tickets_shop ON support_tickets(shop_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_admin ON support_tickets(status, priority, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_messages_ticket ON support_messages(ticket_id, created_at);

CREATE OR REPLACE FUNCTION sbp_support_on_message() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE support_tickets SET
    last_message_at = NEW.created_at, updated_at = now(),
    admin_unread = admin_unread + CASE WHEN NEW.sender_type='user' THEN 1 ELSE 0 END,
    user_unread  = user_unread  + CASE WHEN NEW.sender_type='admin' THEN 1 ELSE 0 END,
    status = CASE WHEN NEW.sender_type='user' AND status='closed' THEN 'open'
                  WHEN NEW.sender_type='admin' AND status='open' THEN 'pending'
                  ELSE status END
  WHERE id = NEW.ticket_id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_support_on_message ON support_messages;
CREATE TRIGGER trg_support_on_message AFTER INSERT ON support_messages
  FOR EACH ROW EXECUTE FUNCTION sbp_support_on_message();

ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_messages ENABLE ROW LEVEL SECURITY;
-- shop access expression inlined (owner OR active staff)
DROP POLICY IF EXISTS p_support_tickets_shop ON support_tickets;
CREATE POLICY p_support_tickets_shop ON support_tickets FOR ALL TO authenticated
  USING (shop_id IN (SELECT id FROM shops WHERE owner_id = auth.uid())
      OR shop_id IN (SELECT shop_id FROM shop_users WHERE user_id = auth.uid() AND is_active = true))
  WITH CHECK (shop_id IN (SELECT id FROM shops WHERE owner_id = auth.uid())
      OR shop_id IN (SELECT shop_id FROM shop_users WHERE user_id = auth.uid() AND is_active = true));
DROP POLICY IF EXISTS p_support_messages_select ON support_messages;
CREATE POLICY p_support_messages_select ON support_messages FOR SELECT TO authenticated
  USING (shop_id IN (SELECT id FROM shops WHERE owner_id = auth.uid())
      OR shop_id IN (SELECT shop_id FROM shop_users WHERE user_id = auth.uid() AND is_active = true));
DROP POLICY IF EXISTS p_support_messages_insert ON support_messages;
CREATE POLICY p_support_messages_insert ON support_messages FOR INSERT TO authenticated
  WITH CHECK (sender_type = 'user'
      AND (shop_id IN (SELECT id FROM shops WHERE owner_id = auth.uid())
        OR shop_id IN (SELECT shop_id FROM shop_users WHERE user_id = auth.uid() AND is_active = true)));

-- Admin RPCs (master-token gated, same pattern as other admin_* RPCs)
CREATE OR REPLACE FUNCTION admin_support_list(p_token text, p_status text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT admin_verify_token(p_token) THEN RAISE EXCEPTION 'unauthorized'; END IF;
  RETURN COALESCE((SELECT jsonb_agg(row_to_json(t) ORDER BY t.last_message_at DESC) FROM (
    SELECT st.*, s.name AS shop_name FROM support_tickets st
    LEFT JOIN shops s ON s.id = st.shop_id
    WHERE p_status IS NULL OR st.status = p_status
    ORDER BY st.last_message_at DESC LIMIT 200) t), '[]'::jsonb);
END $$;
CREATE OR REPLACE FUNCTION admin_support_messages(p_token text, p_ticket uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT admin_verify_token(p_token) THEN RAISE EXCEPTION 'unauthorized'; END IF;
  UPDATE support_tickets SET admin_unread = 0 WHERE id = p_ticket;
  RETURN COALESCE((SELECT jsonb_agg(row_to_json(m) ORDER BY m.created_at) FROM (
    SELECT * FROM support_messages WHERE ticket_id = p_ticket ORDER BY created_at LIMIT 500) m), '[]'::jsonb);
END $$;
CREATE OR REPLACE FUNCTION admin_support_reply(p_token text, p_ticket uuid, p_body text, p_attachment_url text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_shop uuid; v_msg support_messages;
BEGIN
  IF NOT admin_verify_token(p_token) THEN RAISE EXCEPTION 'unauthorized'; END IF;
  SELECT shop_id INTO v_shop FROM support_tickets WHERE id = p_ticket;
  IF v_shop IS NULL THEN RAISE EXCEPTION 'ticket not found'; END IF;
  INSERT INTO support_messages(ticket_id, shop_id, sender_type, body, attachment_url)
  VALUES (p_ticket, v_shop, 'admin', p_body, NULLIF(p_attachment_url,''))
  RETURNING * INTO v_msg;
  RETURN row_to_json(v_msg)::jsonb;
END $$;
CREATE OR REPLACE FUNCTION admin_support_set_status(p_token text, p_ticket uuid, p_status text, p_priority text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT admin_verify_token(p_token) THEN RAISE EXCEPTION 'unauthorized'; END IF;
  UPDATE support_tickets SET status = p_status,
    priority = COALESCE(p_priority, priority), updated_at = now() WHERE id = p_ticket;
END $$;
CREATE OR REPLACE FUNCTION admin_support_unread(p_token text)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  IF NOT admin_verify_token(p_token) THEN RAISE EXCEPTION 'unauthorized'; END IF;
  SELECT COALESCE(SUM(admin_unread),0) INTO n FROM support_tickets WHERE status <> 'closed';
  RETURN n;
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    GRANT SELECT, INSERT, UPDATE ON support_tickets TO authenticated;
    GRANT SELECT, INSERT ON support_messages TO authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    GRANT EXECUTE ON FUNCTION admin_support_list(text,text), admin_support_messages(text,uuid),
      admin_support_reply(text,uuid,text,text), admin_support_set_status(text,uuid,text,text),
      admin_support_unread(text) TO anon, authenticated;
  END IF;
  -- Realtime (RLS still applies to user side; admin uses polling)
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE support_messages; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE support_tickets; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;
COMMIT;
