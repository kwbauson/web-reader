-- migrate:up
alter table books rename column url to old_url;
alter table books add column url text;
update books set url = old_url;
alter table books drop column old_url;

-- migrate:down
alter table books rename column url to new_url;
alter table books add column url text not null default '';
update books set url = new_url where new_url is not null;
alter table books drop column new_url;
