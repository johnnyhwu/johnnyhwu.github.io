---
# weight: 1
title: "Mem0: Scalable Long-Term Memory for AI Agents"
date: 2025-05-13
lastmod: 2026-12-21
draft: false
difficulty: 3
description: "Explore the paper 'Mem0: Building Production-Ready AI Agents with Scalable Long-Term Memory.' Learn how Mem0 addresses long-term memory challenges in LLMs, detailing its core architectures (Mem0 & Mem0<sup>g</sup>), memory management techniques, and experimental results on the LOCOMO dataset."
featuredImage: "featured-image.png"

tags: ["Large Language Model", "Agent Memory"]
categories: ["paper-intro"]
# series: ["getting-start"]
# series_weight: 1
lightgallery: true
license: '<a rel="license external nofollow noopener noreffer" href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank">CC BY-NC 4.0</a>'

url: "paper-intro/:contentbasename"
---

<!--more-->

## What Is Mem0?

**Mem0 is an open-source memory layer for AI agents. It uses an LLM to pull facts worth keeping out of a conversation, stores them outside the model, and retrieves only the few that matter for each new question.** The agent can remember a user across sessions without re-reading the whole chat history every time.

It is developed by [mem0.ai](https://mem0.ai/research), which first [released it on GitHub](https://github.com/mem0ai/mem0/releases/tag/release) in July 2023 and described the design in an April 2025 paper, "[Mem0: Building Production-Ready AI Agents with Scalable Long-Term Memory](https://arxiv.org/abs/2504.19413)". This article explains the paper: the problem, the two architectures, and what the experiments do and don't show.

**One thing to know first:** the open-source package has moved on since the paper. In April 2026 it dropped both the update and delete operations and the graph version described below. The paper is still the best way to understand the design, and the [section on today's Mem0](#how-mem0-has-changed-since-the-paper) covers what is different now.

## The Problem Mem0 Aims to Solve

{{< image src="problem.png" alt="Two side-by-side chat examples: on the left an agent without long-term memory forgets the user is vegetarian and dairy-free and suggests Chicken Alfredo the next day, while on the right an agent with memory correctly recalls those preferences and suggests a vegetarian, dairy-free pasta sauce" caption="[Figure 1] Illustration of memory importance in AI agents." >}}

Mem0 primarily aims to address the long-term memory (LTM) issues faced by AI agents. When an agent lacks LTM, it cannot remember past interactions with humans. This prevents it from tailoring responses to human preferences. As shown in Figure 1 (left), if a user states they are vegetarian and want to avoid dairy at the beginning of a conversation, an agent without LTM might later forget this and offer unsuitable suggestions. Conversely, Figure 1 (right) shows an agent with LTM remembering the user's preferences and providing relevant advice.

Even though the context windows (the amount of recent information an LLM can consider) of current LLMs are constantly expanding, they still can't fully solve the LTM problem. The authors of Mem0 highlight three reasons:
- As interactions increase, the accumulated conversation history and thought processes will eventually exceed the LLM's context window, making it impossible for the LLM to remember all information.
- Human-LLM interactions often jump between different topics. This means if a user asks about Topic A, the LLM's context window might be filled with unrelated information, potentially affecting the quality of its answer for Topic A.
- Most LLMs are based on the Transformer architecture. The self-attention mechanism in Transformers not only increases in computational complexity with a larger context window but its performance can also degrade.

## A Brief Introduction to the Mem0 Method

Mem0 primarily includes two memory architectures:
- **Mem0**: Manages memory purely through an LLM and a vector/relational database.
- **Mem0<sup>g</sup>**: Builds upon **Mem0** by adding a graph-based memory structure.

The table below sets them against the two simpler options, putting the whole history in the prompt and running RAG over raw chat chunks. The numbers come from the paper's Table 2, measured on the LOCOMO benchmark.

| | Full context | RAG over chat chunks | Mem0 | Mem0<sup>g</sup> |
|---|---|---|---|---|
| **What is stored** | The raw conversation | Raw text chunks and embeddings | Short facts in natural language | Facts plus a graph of entities and relations |
| **Work when writing** | None | Chunk and embed | LLM extracts facts, then compares them with old ones | As Mem0, plus entity and relation extraction |
| **Handles changed facts** | The model has to notice | No; old and new chunks coexist | Yes, by updating or deleting | Yes, through conflict detection on the graph |
| **Tokens read per question** | 26,031 | 512 (best setup: two 256-token chunks) | 1,764 | 3,616 |
| **Total latency, p95** | 17.12 s | 1.91 s | 1.44 s | 2.59 s |
| **Judge score (J)** | **72.90%** | 60.97% | 66.88% | 68.44% |

Full context gives the best answers here, because LOCOMO conversations still fit in the window. Mem0's case is that it comes within about six points of that score while reading roughly 7% of the tokens.

### Mem0's Memory Management

{{< image src="mem0.png" alt="Mem0 architecture diagram with an extraction phase where an LLM combines a conversation summary and recent messages into new extracted memories, and an update phase where a tool-calling LLM compares those against the top similar existing memories and decides to add, update, delete or leave them unchanged" caption="[Figure 2] Architectural overview of the Mem0 system showing extraction and update phase." >}}

Mem0's memory management, as shown in Figure 2, is divided into two main phases: the Extraction Phase and the Update Phase.
- **Extraction Phase**: Extracts information worth remembering from the conversation history.
- **Update Phase**: Compares this new information with existing memories, then updates or deletes existing memories accordingly.

Specifically, in the Extraction Phase, an LLM extracts "candidate facts" (potential new memories) based on:
- A summary of long-term past conversations: This summary is periodically generated by another LLM based on conversation records stored in the database.
- The last M conversation turns: These represent the most recent interactions and are the source from which the Extraction Phase extracts candidate facts.

In the Update Phase, each candidate fact is compared with existing memories to ensure consistency in the memory database. For every candidate fact, the K most similar "retrieved memories" (based on embedding similarity) are fetched from the database. These retrieved memories are then compared with the candidate fact.

This comparison is done by an LLM using a technique called "function-calling" to decide on one of the following operations:
- ADD: Since the candidate fact is new information, it's added to the memory database.
- UPDATE: The candidate fact is used to update an existing memory in the database.
- DELETE: An existing memory in the database contradicts the candidate fact, so the existing memory is deleted.
- NOOP: No operation is performed.

Here is how that plays out. Suppose the database already holds "Alice is vegetarian" and "Alice lives in Taipei":

| Alice says | Candidate fact | Operation | Database afterwards |
|---|---|---|---|
| "I just got a dog called Max." | Alice has a dog named Max | ADD | One new memory |
| "I'm vegetarian, and I avoid dairy too." | Alice is vegetarian and avoids dairy | UPDATE | The diet memory gains the dairy detail |
| "I eat meat again these days." | Alice eats meat | DELETE | The vegetarian memory is removed |
| "As I said, I live in Taipei." | Alice lives in Taipei | NOOP | Unchanged |

This step is what separates Mem0 from plain RAG over chat logs. RAG would keep both "vegetarian" and "eats meat" and leave the model to sort out the contradiction when it answers.

In their experiments, the authors set M = 10 for recent conversation turns in the Extraction Phase and K = 10 for retrieved memories in the Update Phase. GPT-4o-mini was used as the LLM for both phases.

### Mem0<sup>g</sup>'s Memory Management

{{< image src="mem0-g.png" alt="Mem0g graph-based architecture diagram where an entity extractor and relations generator turn messages into triplets, a conflict detector searches existing graph nodes for contradictions, and an update resolver applies the changes to update the graph memories" caption="[Figure 3] Graph-based memory architecture of Mem0<sup>g</sup> illustrating entity extraction and update phase." >}}

As seen in Figure 3, **Mem0<sup>g</sup>**'s memory architecture is quite similar to **Mem0**'s, featuring both an Extraction Phase and an Update Phase. The key difference is that **Mem0<sup>g</sup>** uses a graph-based approach to manage memory, while **Mem0** uses vector/relational databases.

In Mem0<sup>g</sup>, memory is represented by a graph \(G\) comprising nodes \( V \), edges \( E \), and labels \( L \). Specifically:

- **Nodes \( V \)**: Represent entities (e.g., Alice, San Francisco).
- **Edges \( E \)**: Represent relationships between entities (e.g., lives_in).
- **Labels \( L \)**: Represent the semantic type of entities (e.g., Alice - Person, San Francisco - City).

Each entity node \(v \in V\) consists of three components:

1. The entity's category (e.g., Person, Location, Event).
2. The entity's embedding \(e_v\), which captures its semantic meaning.
3. The entity's metadata, including its creation time \(t_v\).

In Mem0<sup>g</sup>, relationships between nodes are represented by a triplet \((v_s, r, v_d)\), where \(v_s\) and \(v_d\) are the source and target nodes, and \(r\) is the edge connecting them.

In the **Extraction Phase**, an LLM performs a two-stage process: **Entity Extraction** and **Relationship Generation**.

Entity Extraction involves an Entity Extractor LLM identifying all entities from the conversation history and tagging their types. For example, if the conversation is about travel, entities might include "departure city," "destination," and "departure time." These entities become nodes in the graph and are labeled with categories like "Location" for "departure city" and "Date" for "departure time."

Relationship Generation uses a Relationship Generator LLM to extract relationships between entities from the conversation history and identify their types. For instance, in a travel discussion, the relationship between "departure city" and "destination" might be "Travel From-To," while the relationship between "departure time" and "destination" could be "Travel Date."

In the **Update Phase**, based on newly created triplets \((v_s, r, v_d)\), the embeddings of the source and target nodes are compared with existing nodes in the graph. Nodes similar to these two are retrieved. Then, through Conflict Detection and an Update Resolver, a decision is made whether to add both new nodes to the graph, add only one, or just update existing information in the graph without adding new nodes.

Mem0<sup>g</sup> employs two memory retrieval methods:
- Entity-Centric Approach: Based on a query, it first analyzes the entities in the query. Then, it retrieves related nodes from the graph and constructs a subgraph from these nodes and their existing relationships. This subgraph represents the relevant contextual information for the query.
- Semantic Triplet Approach: Based on a query, it first converts the query into a dense embedding. This embedding is then compared with the embeddings of the textual encodings of all triplets in the graph. The K most similar triplets are retrieved, representing the relevant contextual information for the query.

In the experimental phase, the authors used [Neo4j](https://neo4j.com/) as the graph database and GPT-4o-mini as both the Entity Extractor LLM and the Relationship Generator LLM.

## Mem0's Experimental Results

### Choice of Test Dataset

The authors chose the [LOCOMO](https://aclanthology.org/2024.acl-long.747.pdf) dataset as a benchmark. LOCOMO is specifically designed to evaluate the long-term memory capabilities of models in conversational systems. It contains 10 conversations, each averaging 600 turns (about 26K tokens). Each conversation has an average of 200 questions with corresponding ground truth answers. These questions are categorized into types: Single-Hop, Multi-Hop, Temporal (time-related), and Open-domain.

### Choice of Evaluation Metrics

In addition to standard metrics like **F1 Score (F1)** and **BLEU-1 (B1)**, the authors included **LLM-as-a-Judge (J)** to enhance measurement accuracy. These three metrics assess how closely the LLM's output matches the ground truth.

Besides these, the authors also incorporated **Token Consumption** to measure how many tokens, on average, different methods need to retrieve from the memory database for each query (these tokens become LLM input), and **Latency** to measure the average time different methods take to process each query.

### Experimental Results

{{< image src="exp.png" alt="Results table on LOCOMO reporting F1, BLEU-1 and judge scores across single-hop, multi-hop, open-domain and temporal questions for methods like LoCoMo, MemGPT, A-Mem, LangMem, Zep and Mem0, where Mem0 and Mem0g lead most columns, for example Mem0 at 67.13 J on single hop" caption="[Table 1] Performance comparison of memory-enabled systems across different question types in the LOCOMO dataset." >}}

In Table 1, Mem0 has the best judge score on Single-Hop (67.13) and Multi-Hop (51.15) questions, and Mem0<sup>g</sup> has the best one on Temporal questions (58.13). Baselines such as [MemGPT](../memgpt/), for which only F1 and BLEU-1 are reported, trail on both metrics in every category. On Open-domain questions Zep comes first with 76.60, and Mem0<sup>g</sup> is close behind at 75.71.

The size of the lead varies. The paper puts the relative improvement over the best competing method at 5% for single-hop, 7% for multi-hop and 11% for temporal questions.

The validity of the LOCOMO benchmark has been discussed on Reddit. Some argue that the LOCOMO dataset has issues, with slight modifications to experimental setups reportedly allowing [Zep to outperform Mem0 by 24%](https://www.reddit.com/r/LangChain/comments/1kg5qas/lies_damn_lies_statistics_is_mem0_really_sota_in/). Others believe that [Mem0's experimental setup was flawed, leading to its significant outperformance over other methods](https://www.reddit.com/r/LangChain/comments/1kash7b/i_benchmarked_openai_memory_vs_langmem_vs_letta/).

Additionally, a second noteworthy point is that Mem0<sup>g</sup>, despite incorporating a more complex graph-based structure for memory storage and more intricate Extraction and Update Phases compared to Mem0, only performed better than Mem0 in the Open-Domain and Temporal categories. The authors did not provide an in-depth analysis of why this was the case.

{{< image src="exp-2.png" alt="Chart plotting search latency p50 and p95 in seconds alongside LLM-as-a-judge score for A-Mem, LangMem, RAG, Zep, Mem0 and Mem0g, where Mem0 has the lowest latency (p50 0.15s) while still scoring competitively at 66.9 percent" caption="[Figure 4a] Comparison of search latency at p50 (median) and p95 (95th percentile) across different memory methods (Mem0, Mem0<sup>g</sup>, best RAG variant, Zep, LangMem, and A-Mem)." >}}

{{< image src="exp-3.png" alt="Chart plotting total response latency p50 and p95 in seconds alongside LLM-as-a-judge score for A-Mem, OpenAI, LangMem, RAG, Zep, Mem0, Mem0g and full-context, where Mem0 keeps latency low (p50 0.71s) at 66.9 percent while full-context is slowest but scores highest at 72.9 percent" caption="[Figure 4b] Comparison of total response latency at p50 and p95 across different memory methods (Mem0, Mem0<sup>g</sup>, best RAG variant, Zep, LangMem, OpenAI, full-context, and A-Mem)." >}}

Figures 4a and 4b above show the LLM-as-a-Judge Score, Search Latency, and Total Response Latency for different methods across the entire LOCOMO dataset. Mem0 has the fastest search of all the methods (0.148 s at p50), and both versions score higher than every other memory system and every RAG setup.

Two caveats are easy to miss in the charts. First, full context still scores highest at 72.9%, so what Mem0 offers is a trade: slightly worse answers for far lower latency and token use. Second, LOCOMO conversations average only 26K tokens. A history too long for the context window, which is the case that motivates Mem0, is not tested here.

The graph version adds about 1.6 points overall. In exchange, it stores twice as much (about 14K tokens per conversation against 7K) and searches more slowly (0.476 s against 0.148 s at p50). Unless your questions depend heavily on time or on relationships between people and things, the simpler version looks like the better default.

## How Mem0 Has Changed Since the Paper

**The current open-source Mem0 no longer works the way the paper describes. Since the April 2026 release it only adds memories, never updating or deleting them, and graph memory is available only on Mem0's hosted platform.** The [migration guide](https://docs.mem0.ai/migration/oss-v2-to-v3) lists the details.

| | Paper (April 2025) | Open-source Mem0 (since April 2026) |
|---|---|---|
| **Writing** | Extract facts, then a second LLM step decides | One LLM call that extracts facts |
| **Operations** | ADD, UPDATE, DELETE, NOOP | ADD only |
| **When a fact changes** | The old memory is edited or deleted | Old and new are both kept, and search ranks the current one first |
| **Retrieval** | Embedding similarity | Embedding similarity, BM25 keywords and entity matching combined |
| **Graph memory** | Mem0<sup>g</sup>, using Neo4j | Removed; built into the hosted platform |

The change moves the hard decision from writing to reading. Deleting on write keeps the store small, but a wrong decision by the LLM loses the information for good. Keeping everything is safer, and it means that the ranking has to be good enough to put the current fact on top.

Mem0 [reports](https://github.com/mem0ai/mem0) that its LoCoMo score rose from 71.4 to 92.5 with the new design. Treat that number with care: it is the vendor's own benchmark, it was measured on the hosted platform, and the project itself says open-source users should not expect identical results. It also can't be compared with the paper's 66.88, because the setup is different.

### A Minimal Example

With the current package (`pip install mem0ai`), adding and searching memories looks like this:

```python
from mem0 import Memory

memory = Memory()   # uses OpenAI by default, so set OPENAI_API_KEY

memory.add(
    [{"role": "user", "content": "I'm vegetarian and I avoid dairy."}],
    user_id="alice",
)

hits = memory.search("What should I cook tonight?", filters={"user_id": "alice"}, top_k=3)
for hit in hits["results"]:
    print(hit["memory"], hit["score"])
```

If you are following an older tutorial, note that `search()` now takes the user ID inside `filters`. Passing `user_id=` directly raises an error.

## Mem0 vs MemGPT vs LangMem

**The main difference is who manages the memory. In Mem0 a separate pipeline does it outside the agent, in MemGPT the agent edits its own memory through tool calls, and LangMem is a toolkit for building either style into a LangGraph application.**

| | Mem0 | [MemGPT](../memgpt/) (now Letta) | [LangMem](../../other/langmem-intro/) |
|---|---|---|---|
| **Core idea** | A memory layer you call from any agent | An operating system for the agent's context window | Memory tools for LangGraph |
| **Who decides what to keep** | An extraction step in the pipeline | The agent itself | The agent, or a background process |
| **Fits when** | You have an agent and want to add user memory | You want an agent built around self-managed memory | You already use LangGraph |

For newer research directions, see [MIRIX](../mirix/), which splits memory into several specialized types, and [Jev-Mem](../jev-mem/), which hands the many small memory decisions to a small scoring model.

## FAQ

### Is Mem0 the same as RAG?

Not quite. Both retrieve text to put in the prompt, but RAG usually searches documents that already exist, while Mem0 writes its own memories from conversations and then searches those. You can use both in one agent: RAG for company documents, Mem0 for what each user told you.

### Do I need Mem0 if my model has a very long context window?

For short histories, probably not. In the paper's own experiments, full context scored higher. A memory layer pays off when conversations continue for weeks, when many users each have their own history, or when reading everything for each reply is too slow or too expensive.

### Is Mem0 free?

The open-source package is free to run yourself, though you still pay for the LLM and embedding calls it makes. Mem0 also runs a hosted platform with a free tier. As of December 2026, its [pricing page](https://mem0.ai/pricing) lists graph memory only under the custom plan.

## Conclusion

This article introduced the paper "[Mem0: Building Production-Ready AI Agents with Scalable Long-Term Memory](https://arxiv.org/abs/2504.19413)", explaining how **Mem0** and **Mem0<sup>g</sup>** manage long-term memory by processing raw conversation logs through Extraction and Update Phases, and how Mem0<sup>g</sup> utilizes a graph-based structure to store memories.

On the LOCOMO dataset, both versions beat the other memory systems overall and answered far faster than reading the full conversation, which still gave the best answers. The idea to take away is the design question that every memory system has to settle: do you resolve contradictions when you write a memory, as the paper does, or when you read it, as Mem0 does today?

The paper does not detail the prompts used in Mem0 and Mem0<sup>g</sup>. However, two prompt files can be found on GitHub. The links below point to version 1.0.0, because the graph code has since been removed from the main branch:
- **Mem0**: [mem0/configs/prompts.py](https://github.com/mem0ai/mem0/blob/v1.0.0/mem0/configs/prompts.py)
- **Mem0<sup>g</sup>**: [mem0/graphs/utils.py](https://github.com/mem0ai/mem0/blob/v1.0.0/mem0/graphs/utils.py)