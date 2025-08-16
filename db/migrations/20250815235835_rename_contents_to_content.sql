-- migrate:up
alter table books rename column contents to content;
alter table books rename column prev_contents to prev_content;
alter table books rename column next_contents to next_content;

-- migrate:down
alter table books rename column content to contents;
alter table books rename column prev_content to prev_contents;
alter table books rename column next_content to next_contents;
