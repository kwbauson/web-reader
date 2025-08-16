-- migrate:up
alter table books add column contents text not null default '';
alter table books add column prev_title text;
alter table books add column prev_contents text;
alter table books add column prev_url text;
alter table books add column next_title text;
alter table books add column next_contents text;
alter table books add column next_url text;
  

-- migrate:down
alter table books drop column contents;
alter table books drop column prev_title;
alter table books drop column prev_contents;
alter table books drop column prev_url;
alter table books drop column next_title;
alter table books drop column next_contents;
alter table books drop column next_url;
