-- migrate:up
alter table books add column location integer not null;

-- migrate:down
alter table books drop column location;
