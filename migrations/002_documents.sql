create table documents (
  id uuid primary key,
  owner_id text not null references "user" ("id") on delete cascade,
  title text not null,
  -- Goes up with every save. A save names the one it is based on.
  revision integer not null default 1,
  -- json, not jsonb: keeps the text exactly as the editor wrote it.
  snapshot json not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  -- Set while the document is in "Recently deleted".
  deleted_at timestamptz
);
create index documents_owner_idx on documents (owner_id, updated_at desc);

create table document_versions (
  id uuid primary key,
  document_id uuid not null references documents (id) on delete cascade,
  kind text not null check (kind in ('auto', 'restored', 'conflict', 'named')),
  -- Only for 'named'.
  name text,
  -- Only for 'conflict': the browser tab, so that repeated conflicts from it leave one version.
  tab uuid,
  snapshot json not null,
  saved_at timestamptz not null
);
create index document_versions_document_idx on document_versions (document_id, saved_at desc);

create table ai_usage (
  user_id text not null references "user" ("id") on delete cascade,
  day date not null,
  requests integer not null,
  primary key (user_id, day)
);
