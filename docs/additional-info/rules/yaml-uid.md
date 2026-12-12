#### When an Id Is Written

The rule writes an id only when the UID key is missing, has no value, or (with Replace invalid values on) holds something that is not a UUID. A valid UUID of any version is never changed, so changing the Format setting does not change the ids a vault already has.

The rule leaves the note alone when the frontmatter does not parse, and when an invalid value is a block scalar, an anchor, an alias or a tagged value, because replacing one of those could break the frontmatter.

#### Copied Notes

The Linter looks at one file at a time, so it cannot tell when two notes have the same id. A note that is copied with its frontmatter keeps the id of the note it was copied from. Remove the id from the copy and the rule will give it a new one.

#### UUIDv7 Timestamps

A UUIDv7 starts with a timestamp, so anyone who can see the id can read the time in it. The rule uses the date created value of YAML Timestamp when it is in ISO 8601 format, then the file's created time, then the current time.
