# Using the CLI

The `oumua` command does everything Studio does, from a terminal.

```sh
oumua new my-app            # create a project from the default template
cd my-app
oumua run                   # compile and run the entry file
oumua check                 # type-check only
oumua test                  # run test blocks in tests/
oumua format                # format sources in place (--check to verify only)
oumua debug                 # interactive terminal debugger
oumua profile               # hot functions and lines
oumua doctor                # environment check
```

Packages and Cloud use the same login, an API key from **Account → API keys**:

```sh
oumua login                 # paste the key when asked (it's stored in your user config)
oumua add jsonkit
oumua deploy my-app --create
oumua logs my-app --follow
```

Never put an API key on the command line or in a file you commit.

The complete list of commands and options is in the [CLI reference](#/reference/cli).
