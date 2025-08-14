-- migrate:up
alter table books drop column prev_link;
alter table books drop column next_link;

-- migrate:down
alter table books add column prev_link text;
alter table books add column next_link text;

