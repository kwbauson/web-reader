-- migrate:up
create table settings (
  lock char(1) not null default 'X',
  page text not null,
  book_id integer,

  primary key(lock),
  foreign key(book_id) references books(id),
  constraint ck_settings_lock check (lock = 'X'),
  constraint ck_settings_page check (page in ('library', 'reader'))
);

insert into settings (page) values ('library');

-- migrate:down
drop table settings;
