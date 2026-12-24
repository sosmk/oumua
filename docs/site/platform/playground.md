# Playground

The [Playground](/playground/) is a single-file OUMUA editor in the browser.

- **Diagnostics** come from the real compiler running in your browser (a Web Worker). Nothing is executed in the browser.
- **Run** sends the program to the sandboxed runner: a separate process with no file-system writes, no child processes, an empty environment, and limits on time (5–10 s), memory and output. On most servers running requires a free account; operators enable anonymous runs only after container isolation has been verified.
- **Examples** load programs from the OUMUA repository.
- **Share** creates a link anyone can open (sign-in required to create one). People who open it can run their own copy.
- **Save to my projects** turns the program into a Studio project.

Your current draft is kept in the browser's local storage.
