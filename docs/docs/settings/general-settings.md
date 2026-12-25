# General Settings

## Default Escape Character

The default character to use to escape YAML values when a single quote and double quote are not present.

| List Item | Description | Is Default Value |
| --------- | ----------- | ---------------- |
| `"` | Use a double quote to escape if no single or double quote is present | `true` |
| `'` | Use a single quote to escape if no single or double quote is present | `false` |


## Yaml aliases section style

The style of the YAML aliases section

| List Item | Description | Is Default Value |
| --------- | ----------- | ---------------- |
| `multi-line` | ```aliases:\n  - Title``` | `false` |
| `single-line` | ```aliases: [Title]```| `true` |
| `single string comma delimited` | ```aliases: Title, Other Title``` | `false` |
| `single string to single-line` | Aliases will be formatted as a string if there is 1 or fewer elements like so ```aliases: Title```. If there is more than 1 element, it will be formatted like a single-line array. | `false` |
| `single string to multi-line` | Aliases will be formatted as a string if there is 1 or fewer elements like so ```aliases: Title```. If there is more than 1 element, it will be formatted like a multi-line array.| `false` |

## Default YAML array section style

The style of YAML arrays that are not `tags` or `aliases`. Format YAML array uses it for arrays not in `Force key values to be single-line arrays` or `Force key values to be multi-line arrays`, and Move inline fields to YAML uses it for keys that get more than one value.

| List Item | Description | Is Default Value |
| --------- | ----------- | ---------------- |
| `multi-line` | ```key:\n  - value``` | `false` |
| `single-line` | ```key: [value]``` | `true` |

## Background worker timeout

How long a background worker can spend linting a file before it is stopped. The file is skipped without being changed and a warning is shown. The Linter then moves on to the next file.

A change applies to the files that start linting after it is made. The time that a file waits for a worker does not count.

| List Item | Description | Is Default Value |
| --------- | ----------- | ---------------- |
| `None` | There is no limit | `true` |
| `30 seconds` | Stop after 30 seconds | `false` |
| `1 minute` | Stop after 1 minute | `false` |
| `5 minutes` | Stop after 5 minutes | `false` |
| `15 minutes` | Stop after 15 minutes | `false` |
| `30 minutes` | Stop after 30 minutes | `false` |
