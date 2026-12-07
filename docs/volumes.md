# Missing fund requests: volumes

A typical week, over the last quarter. Handling time is the time a person spends today, from reading the message to
sending the reply.

| Decision | Share of requests | Requests per week | Average handling time | Hours per week |
| --- | --- | --- | --- | --- |
| `map` | 38% | 114 | 2 min | 3.8 |
| `add` | 30% | 90 | 9 min | 13.5 |
| `ask_client` | 16% | 48 | 4 min | 3.2 |
| `reject` | 12% | 36 | 6 min | 3.6 |
| `duplicate` | 4% | 12 | 1 min | 0.2 |
| **Total** | | **300** | | **24.3** |

## What a mistake costs

- **Wrong `add`**: the catalogue is shared by every client. A wrong instrument shows up in search for everyone and takes
  an engineer to clean up.
- **Wrong `map`** (for example to the wrong share class): the client tracks the wrong price and fees without knowing it.
- **Wrong `reject`**: the client leaves with a wrong answer. Some of them churn.
- **Unneeded `ask_client`**: a slower answer and a client who has to write again, but nothing breaks.
