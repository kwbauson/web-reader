-- migrate:up
create table books(
  id integer not null,
  timestamp datetime not null,
  title text not null,
  url text not null,
  prev_link text,
  next_link text,

  primary key(id)
);

-- migrate:down
drop table books;
