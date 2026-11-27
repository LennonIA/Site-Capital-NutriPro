-- Modelos de mensagem (WhatsApp click-to-chat: o envio é sempre manual, uma pessoa por vez).
CREATE TABLE IF NOT EXISTS message_template(
    key TEXT PRIMARY KEY, audience TEXT NOT NULL CHECK(audience IN ('company','worker','geral')),
    title TEXT NOT NULL, body TEXT NOT NULL, updated_by INTEGER, updated INTEGER NOT NULL
);
