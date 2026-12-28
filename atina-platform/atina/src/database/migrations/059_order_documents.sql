BEGIN;

-- Proforma and contract PDFs issued per order (or per partner), with their acceptance state.
-- pdf_sha256 identifies the exact issued file the counterparty accepts or signs.
CREATE TABLE IF NOT EXISTS order_documents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payment_id UUID REFERENCES payments(id) ON DELETE SET NULL,
  kind VARCHAR(32) NOT NULL
    CHECK (kind IN ('proforma', 'order_form', 'enterprise_agreement', 'partner_agreement')),
  number VARCHAR(64) NOT NULL,
  template_version VARCHAR(128),
  terms_version VARCHAR(32),
  prevailing_language VARCHAR(2),
  pdf_path TEXT NOT NULL,
  pdf_sha256 CHAR(64) NOT NULL,
  -- Contract PDF input (parties, items, terms context) so the accepted copy reprints the same document.
  render_input JSONB,
  status VARCHAR(16) NOT NULL DEFAULT 'issued'
    CHECK (status IN ('issued', 'sent_for_signature', 'accepted', 'signed', 'declined', 'expired', 'void')),
  acceptance_method VARCHAR(16) CHECK (acceptance_method IN ('click', 'esign')),
  esign_provider VARCHAR(32),
  esign_request_id VARCHAR(128),
  esign_level VARCHAR(48),
  signed_pdf_path TEXT,
  signed_pdf_sha256 CHAR(64),
  audit_trail_path TEXT,
  accepted_at TIMESTAMPTZ,
  accepted_ip VARCHAR(64),
  accepted_user_agent VARCHAR(512),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_order_documents_payment_kind
  ON order_documents (payment_id, kind) WHERE payment_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_order_documents_esign_request
  ON order_documents (esign_provider, esign_request_id) WHERE esign_request_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_order_documents_user ON order_documents (user_id, created_at DESC);

-- Append-only audit trail: issue, send, view, click acceptance, provider webhooks.
CREATE TABLE IF NOT EXISTS order_document_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  document_id UUID NOT NULL REFERENCES order_documents(id) ON DELETE CASCADE,
  event VARCHAR(48) NOT NULL,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actor_user_id UUID,
  ip VARCHAR(64),
  user_agent VARCHAR(512),
  method VARCHAR(16),
  document_sha256 CHAR(64),
  template_version VARCHAR(128),
  provider_event_id VARCHAR(128),
  payload JSONB
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_order_document_events_provider_event
  ON order_document_events (provider_event_id) WHERE provider_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_order_document_events_document ON order_document_events (document_id, at);

COMMIT;
