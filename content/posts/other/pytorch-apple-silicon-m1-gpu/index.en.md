---
# weight: 1
title: "PyTorch on Apple Silicon: MPS Setup, Speed, Fixes"
date: 2023-05-18
lastmod: 2026-12-21
draft: false
difficulty: 2
description: "Does PyTorch work on Apple Silicon? Yes, through the MPS backend. Install the stable build on an M-series Mac, compare MPS vs CUDA, CPU and MLX, and fix out-of-memory errors with PYTORCH_MPS_HIGH_WATERMARK_RATIO."
featuredImage: "featured-image.jpeg"

tags: ["PyTorch", "Deep Learning"]
categories: ["other"]
# series: ["getting-start"]
# series_weight: 1
lightgallery: true

url: "other/:contentbasename"
---

<!--more-->

## Does PyTorch Work on Apple Silicon?

**Yes. PyTorch runs natively on Apple Silicon (M1 and every later M-series chip), and it can train on the Mac's built-in GPU through the MPS (Metal Performance Shaders) backend.** You install the normal stable release with `pip install torch torchvision`, then move your model and tensors to `torch.device("mps")`. No nightly build and no CUDA are involved.

PyTorch [announced Mac GPU support](https://pytorch.org/blog/introducing-accelerated-pytorch-training-on-mac/) on May 18, 2022, and it shipped in version 1.12. The first version of this post, from May 2023, still walked through a nightly build on Python 3.8. That route is obsolete, so I rewrote the post in December 2026 and tested the uv install and the Python snippets below with PyTorch 2.16.0 on an M5 MacBook Air (24 GB of memory, macOS 26.5).

{{< image src="pytorch-announcement.jpeg" alt="Promotional graphic from PyTorch's official blog post announcing Apple Silicon GPU support" caption="PyTorch's official blog post announcing Apple Silicon GPU support" >}}

## Checking Your macOS Version

PyTorch reaches the Mac GPU through Apple's Metal, so the operating system sets the floor. Check yours with:

```bash
sw_vers
uname -m
```

`uname -m` should print `arm64`. For PyTorch 2.16.0, the stable release as of December 2026, you need:

| Requirement | Minimum | Where it comes from |
|---|---|---|
| Chip | Apple Silicon (arm64) | The macOS wheels on [PyPI](https://pypi.org/project/torch/) are arm64 only |
| macOS to install | 14 | The wheels are tagged `macosx_14_0_arm64` |
| macOS for the GPU | 15 | The [MPS documentation](https://docs.pytorch.org/docs/2.16/notes/mps.html) asks for 15.0+ |
| Python | 3.11 | Package metadata on PyPI |

The gap between the two macOS rows matters. On macOS 14 the package can install without complaint while the GPU stays unavailable, so go by the higher number.

## Installing PyTorch on Apple Silicon

Give each project its own virtual environment so that its packages can't break another project's. Pick one of these two routes.

**Option A: [uv](https://docs.astral.sh/uv/)** (fast, and it downloads an arm64 Python for you):

```bash
uv venv --python 3.12
source .venv/bin/activate
uv pip install torch torchvision
```

**Option B: conda** (if you already use [Miniconda](https://www.anaconda.com/docs/getting-started/miniconda/main)):

```bash
conda create --name pytorch-mps python=3.12
conda activate pytorch-mps
pip install torch torchvision
```

You don't need `--pre`, a nightly index or a special "Mac" package. The default arm64 wheel already contains the MPS backend.

The classic mistake is using an x86 build of Python or Miniconda. It runs under Rosetta translation, which costs you speed and hides the GPU-enabled wheels from pip. This one-liner tells you which build you have:

```bash
python -c "import platform; print(platform.machine())"
```

If it prints `x86_64`, reinstall the arm64 version of Python before going any further.

### Verifying the Install

```python
import torch

print(torch.__version__)
print(torch.backends.mps.is_built())      # was this build compiled with MPS?
print(torch.backends.mps.is_available())  # can this machine actually use it?
```

Both checks should print `True`. If `is_built()` is `False`, you have the wrong package. If only `is_available()` is `False`, look at your macOS version.

## Using the MPS GPU in PyTorch

On an Nvidia machine you would write `torch.device("cuda")`. On a Mac, swap `cuda` for `mps`; `.to(device)` works exactly as before. The version below picks the best device it finds, so the same script runs on your laptop and on a cloud GPU:

```python
import torch

if torch.cuda.is_available():
    device = torch.device("cuda")
elif torch.backends.mps.is_available():
    device = torch.device("mps")
else:
    device = torch.device("cpu")

model = torch.nn.Linear(64, 8).to(device)
x = torch.randn(32, 64, device=device)

with torch.autocast(device_type=device.type, dtype=torch.bfloat16):
    loss = model(x).square().mean()
loss.backward()
```

Two habits carry over badly from CUDA:

- **Timing.** GPU work is asynchronous. Call `torch.mps.synchronize()` before you read the clock, or you will measure how fast Python queues the work rather than how fast it runs.
- **Hard-coded `.cuda()` calls.** They fail on a Mac. Replace them with `.to(device)`.

## MPS vs CUDA vs CPU vs MLX

**Use MPS to develop and run small experiments on a Mac in PyTorch, CUDA for serious training, the CPU for tiny models and double precision, and MLX when you only target Apple Silicon and are happy to leave the PyTorch ecosystem.** MPS and CUDA are backends of the same framework, while [MLX](https://github.com/ml-explore/mlx) is a separate framework from Apple.

| | PyTorch + MPS | PyTorch + CUDA | PyTorch + CPU | MLX |
|---|---|---|---|---|
| **Hardware** | Apple Silicon GPU | Nvidia GPU | Any machine | Apple Silicon GPU and CPU |
| **Code** | Standard PyTorch | Standard PyTorch | Standard PyTorch | Its own API, close to NumPy and PyTorch |
| **Memory** | Shared with macOS and your apps | Dedicated VRAM | System RAM | Shared; arrays move between CPU and GPU without copies |
| **`float64`** | Not supported | Supported | Supported | CPU only |
| **Library support** | Most of PyTorch; CUDA-only extensions won't run | The widest; most papers and kernels target it first | Nearly everything, slowly | A smaller, Apple-focused set such as `mlx-lm` |
| **Best for** | Prototyping, debugging, small training runs | Large models, multi-GPU jobs, production training | Tiny models, debugging, double precision | Running and fine-tuning LLMs locally on a Mac |

The Mac's main advantage is memory. Its GPU can use most of the system RAM, so a Mac with plenty of memory can hold a model that won't fit on a consumer Nvidia card. Fitting in memory doesn't make it fast, though.

MPS does not use the Mac's Neural Engine (NPU); the `mps` device is the GPU. To run a trained model on the Neural Engine, you convert it to Core ML.

## How Much Faster Is the GPU?

**In my runs the MPS GPU was a little over 3 times as fast as the CPU for convolutional networks, and about 3 times slower for a very small one.** I timed full training steps (forward, backward, optimizer) on synthetic data, on a fanless M5 MacBook Air with PyTorch 2.16.0. Each number is the median of three short runs after a warm-up.

| Model and batch | CPU per step | MPS per step | MPS vs CPU |
|---|---|---|---|
| MNIST-style CNN, batch 64 | 9.93 ms | 2.72 ms | 3.7× faster |
| ResNet-18 at 224×224, batch 32 | 544 ms | 164 ms | 3.3× faster |
| Two-layer MLP with 32 hidden units, batch 32 | 0.09 ms | 0.27 ms | 3× **slower** |

The last row explains many "why is MPS slower than my CPU?" posts. Every operation sent to the GPU has a fixed launch cost. When the operation itself is tiny, that cost is most of the bill. A larger batch or a larger model spreads it out. These are short runs, so a fanless laptop may slow down further once it heats up over a long job.

### The Original M1 Numbers

For comparison, here is what I measured in the first version of this post on a 2020 M1 MacBook Air, using the [MNIST example from pytorch/examples](https://github.com/pytorch/examples/blob/main/mnist/main.py) with batch size 64:

{{< image src="training-time-mnist.jpg" alt="Bar chart comparing per-epoch training time for M1 CPU vs. M1 GPU on MNIST, with the GPU noticeably faster" caption="Training Time of M1 CPU vs. M1 GPU on MNIST" >}}

An epoch took about 28.96 seconds on the CPU and 18.26 seconds on the GPU, a **36.95% reduction**. That includes data loading, which the table above leaves out, so don't compare the two directly.

[Sebastian Raschka](https://sebastianraschka.com/blog/2022/pytorch-m1-gpu.html) ran a larger test at the time, training VGG16 on CIFAR-10 across several machines. On the M1 Pro, the GPU cut training time by **44.54%** compared with the CPU:

{{< image src="vgg16-cifar10-benchmark.jpg" alt="Bar chart comparing VGG16 training time on CIFAR-10 across different hardware devices, including M1 CPU, M1 GPU, and others" caption="VGG16 on CIFAR10 [source: sebastianraschka.com]" >}}

## Fixing MPS Out of Memory: PYTORCH_MPS_HIGH_WATERMARK_RATIO

**`PYTORCH_MPS_HIGH_WATERMARK_RATIO` sets the hard limit on how much memory PyTorch may allocate on the Mac GPU, as a multiple of the size Metal recommends. The default is 1.7. Setting it to `0.0` removes the limit, which can clear an out-of-memory error but can also freeze the whole Mac.**

It usually comes up because the error message itself suggests it:

```
RuntimeError: MPS backend out of memory (MPS allocated: ..., max allowed: ...).
Use PYTORCH_MPS_HIGH_WATERMARK_RATIO=0.0 to disable upper limit for memory
allocations (may cause system failure).
```

To see what the ratio means on your machine:

```python
import torch

print(torch.mps.recommended_max_memory() / 1e9)    # Metal's recommended size, in GB
print(torch.mps.driver_allocated_memory() / 1e9)   # what this process holds now
```

My 24 GB Mac reports about 19.1 GB. At the default ratio of 1.7 the limit is about 32 GB, more than the machine physically has. So the Mac usually starts swapping to disk and crawls long before PyTorch raises an error. **If training suddenly becomes many times slower, suspect memory first.**

| Setting | Effect | When to use it |
|---|---|---|
| Unset (1.7) | Can exceed physical memory and swap | Fine for most work |
| `0.0` | No limit | A last resort, for a job that only just misses. Save your work first |
| Below 1.4, such as `0.8` | Fails early with a clear error instead of swapping | Shared machines, long unattended runs |

### "Invalid Low Watermark Ratio 1.4"

Lowering the limit has a trap. This command crashes on PyTorch 2.16.0:

```bash
PYTORCH_MPS_HIGH_WATERMARK_RATIO=0.8 python train.py
# RuntimeError: invalid low watermark ratio 1.4
```

There is a second setting, `PYTORCH_MPS_LOW_WATERMARK_RATIO`, which marks the point where PyTorch starts trying to free memory. It defaults to 1.4 on Apple Silicon and can't be higher than the high ratio, so you have to lower both:

```bash
PYTORCH_MPS_HIGH_WATERMARK_RATIO=0.8 PYTORCH_MPS_LOW_WATERMARK_RATIO=0.6 python train.py
```

Set these in the shell, before Python starts. The definitions are in the [MPS environment variable docs](https://docs.pytorch.org/docs/2.16/mps_environment_variables.html).

### What to Try Before Removing the Limit

1. Halve the batch size, and use gradient accumulation to keep the effective batch the same.
2. Turn on `torch.autocast` with `bfloat16` or `float16`.
3. Wrap evaluation in `torch.no_grad()`, and log `loss.item()` rather than keeping `loss` itself alive.
4. Quit browsers and other heavy apps. They share the same memory as the GPU.
5. Call `torch.mps.empty_cache()` between phases. It returns cached blocks but can't free tensors you still reference.

## Other Common MPS Errors

**"Cannot convert a MPS Tensor to float64 dtype."** Metal has no double type, so MPS can't hold `float64` at all. The usual source is a NumPy array, which defaults to `float64`. Convert it before moving it: `torch.from_numpy(a).float().to("mps")`.

**"The operator ... is not currently implemented for the MPS device."** Run the script with `PYTORCH_ENABLE_MPS_FALLBACK=1` and PyTorch will send that operator to the CPU. Expect a slowdown if it sits inside a hot loop, because data crosses over on every call. This does not help with the `float64` error above.

**The loss is NaN or differs from the CPU.** Run one batch on both devices with the same seed and compare layer by layer. If the CPU is right and MPS is wrong, upgrade PyTorch first, since many of these bugs have been fixed over time.

**`DataLoader` crashes with `num_workers > 0`.** macOS starts worker processes by re-importing your script. Put the training code under `if __name__ == "__main__":`.

## FAQ

### Do I need an M1 specifically, or do newer chips work?

Any Apple Silicon chip works, and the code is identical. The device is always `"mps"`, whichever chip you have.

### Can I use CUDA on a Mac?

No. CUDA needs an Nvidia GPU, and Apple Silicon Macs can't use one. Write device-agnostic code as shown above, develop with MPS, and switch to a cloud GPU for the big runs.

### Does PyTorch still support Intel Macs?

Not in current releases. PyTorch stopped publishing Intel macOS wheels after version 2.2, so on an Intel Mac you are limited to old versions or a remote machine.

## Conclusion

PyTorch on Apple Silicon no longer needs special steps: use an arm64 Python 3.11 or newer on macOS 15 or later, run `pip install torch torchvision`, and pass `"mps"` as the device. Expect a real speedup on convolutional networks and larger models, none on very small ones, and watch memory before you touch the watermark ratio.

I'd still not make a laptop my main training machine. Hours of sustained load means heat and throttling, and a single Nvidia GPU has far better library support. For debugging and small experiments, though, it's a very comfortable setup. A good next step is a real model, such as this [ResNet image classifier in PyTorch](../pytorch-resnet-image-classifier/).
