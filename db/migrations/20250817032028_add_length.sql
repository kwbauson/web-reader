-- migrate:up
alter table books add column length integer not null default 0;
alter table books add column prev_length integer;
alter table books add column next_length integer;


-- migrate:down
alter table books drop column length;
alter table books drop column prev_length;
alter table books drop column next_length;
