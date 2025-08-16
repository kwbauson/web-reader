-- migrate:up
alter table books drop column timestamp;
alter table books add column timestamp integer not null default 0;

-- migrate:down
alter table books drop column timestamp;
alter table books add column timestamp text not null default '';
