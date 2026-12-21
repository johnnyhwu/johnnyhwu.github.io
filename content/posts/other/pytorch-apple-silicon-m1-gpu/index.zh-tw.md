---
# weight: 1
title: "PyTorch 在 Apple Silicon Mac 上怎麼用？MPS 安裝、效能與除錯"
date: 2023-05-18
lastmod: 2026-12-21
draft: false
difficulty: 2
description: "PyTorch 能在 Apple Silicon（M1 之後的 M 系列 Mac）上跑嗎？可以，靠的是 MPS 後端。本文用穩定版一步步安裝，比較 MPS、CUDA、CPU 與 MLX，並說明 PYTORCH_MPS_HIGH_WATERMARK_RATIO 的設定與記憶體不足的解法。"
featuredImage: "featured-image.jpeg"

tags: ["PyTorch", "Deep Learning"]
categories: ["other"]
# series: ["getting-start"]
# series_weight: 1
lightgallery: true

url: "other/:contentbasename"
---

<!--more-->

## PyTorch 可以在 Apple Silicon 上跑嗎？

**可以。PyTorch 原生支援 Apple Silicon（M1 與之後所有 M 系列晶片），並且能透過 MPS（Metal Performance Shaders）後端，直接用 Mac 內建的 GPU 訓練模型。** 只要用 `pip install torch torchvision` 裝一般的穩定版，再把模型與 Tensor 搬到 `torch.device("mps")` 就好，不需要 nightly 版本，也跟 CUDA 無關。

PyTorch 在 2022 年 5 月 18 日[宣布支援 Mac GPU](https://pytorch.org/blog/introducing-accelerated-pytorch-training-on-mac/)，並隨 1.12 版推出。這篇文章的初版寫於 2023 年 5 月，當時教的還是 Python 3.8 加 nightly build，那套做法早就過時了。所以我在 2026 年 12 月整篇重寫，下面的 uv 安裝流程與 Python 程式碼，都在 M5 MacBook Air（24 GB 記憶體、macOS 26.5）上用 PyTorch 2.16.0 實際測過。

{{< image src="pytorch-announcement.jpeg" alt="PyTorch 官方部落格宣布支援 Apple Silicon GPU 的宣傳圖" caption="PyTorch 於官方部落格宣布支援 Apple Silicon GPU" >}}

## 確認 macOS 版本

PyTorch 要透過 Apple 的 Metal 才碰得到 Mac 的 GPU，所以門檻是由作業系統決定的。先查一下自己的環境：

```bash
sw_vers
uname -m
```

`uname -m` 應該要印出 `arm64`。以 2026 年 12 月的穩定版 PyTorch 2.16.0 來說，需要：

| 需求 | 最低版本 | 依據 |
|---|---|---|
| 晶片 | Apple Silicon（arm64） | [PyPI](https://pypi.org/project/torch/) 上的 macOS wheel 只有 arm64 |
| 能安裝的 macOS | 14 | wheel 標記為 `macosx_14_0_arm64` |
| 能用 GPU 的 macOS | 15 | [MPS 官方文件](https://docs.pytorch.org/docs/2.16/notes/mps.html)要求 15.0 以上 |
| Python | 3.11 | PyPI 上的套件資訊 |

兩個 macOS 門檻不一樣，這點要小心：在 macOS 14 上，套件可能順利裝完，GPU 卻不能用。請以比較高的那個數字為準。

## 在 Apple Silicon 上安裝 PyTorch

每個專案各用一個虛擬環境，套件才不會互相打架。下面兩種方式選一種就好。

**方式 A：[uv](https://docs.astral.sh/uv/)**，速度快，還會自動幫你下載 arm64 版的 Python：

```bash
uv venv --python 3.12
source .venv/bin/activate
uv pip install torch torchvision
```

**方式 B：conda**，適合本來就在用 [Miniconda](https://www.anaconda.com/docs/getting-started/miniconda/main) 的人：

```bash
conda create --name pytorch-mps python=3.12
conda activate pytorch-mps
pip install torch torchvision
```

不用加 `--pre`、不用指定 nightly 來源，也沒有什麼「Mac 專用套件」。預設的 arm64 wheel 就已經包含 MPS 後端。

最常見的錯誤，是裝到 x86 版的 Python 或 Miniconda。這樣整個環境會跑在 Rosetta 轉譯之下，不只變慢，pip 也找不到支援 GPU 的 wheel。用這一行就能確認：

```bash
python -c "import platform; print(platform.machine())"
```

如果印出 `x86_64`，請先換成 arm64 版的 Python 再繼續。

### 確認安裝成功

```python
import torch

print(torch.__version__)
print(torch.backends.mps.is_built())      # 這個版本編譯時有沒有包含 MPS？
print(torch.backends.mps.is_available())  # 這台機器現在能不能用？
```

後兩行都應該是 `True`。如果 `is_built()` 是 `False`，代表裝錯套件；如果只有 `is_available()` 是 `False`，就回頭檢查 macOS 版本。

## 在 PyTorch 中使用 MPS GPU

在 Nvidia 的機器上，我們會寫 `torch.device("cuda")`。換到 Mac 上，把 `cuda` 改成 `mps` 就行，`.to(device)` 的用法完全一樣。下面的寫法會自動挑選可用的裝置，同一份程式在筆電與雲端 GPU 上都能跑：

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

從 CUDA 搬過來時，有兩個習慣要改：

- **計時**：GPU 是非同步執行的。看時間之前要先呼叫 `torch.mps.synchronize()`，否則量到的只是 Python 把工作排進去的速度，不是真正算完的速度。
- **寫死的 `.cuda()`**：在 Mac 上會直接報錯，請改成 `.to(device)`。

## MPS vs CUDA vs CPU vs MLX 比較

**想在 Mac 上用 PyTorch 開發、跑小實驗，選 MPS；要認真訓練，選 CUDA；模型很小或需要雙精度，用 CPU；只打算在 Apple Silicon 上跑，也願意離開 PyTorch 生態系，可以考慮 MLX。** MPS 與 CUDA 是同一個框架底下的不同後端，[MLX](https://github.com/ml-explore/mlx) 則是 Apple 推出的另一套框架。

| | PyTorch + MPS | PyTorch + CUDA | PyTorch + CPU | MLX |
|---|---|---|---|---|
| **硬體** | Apple Silicon GPU | Nvidia GPU | 任何機器 | Apple Silicon 的 GPU 與 CPU |
| **程式碼** | 標準 PyTorch | 標準 PyTorch | 標準 PyTorch | 自己的 API，風格接近 NumPy 與 PyTorch |
| **記憶體** | 與 macOS 和其他 App 共用 | 獨立 VRAM | 系統記憶體 | 共用，陣列在 CPU 與 GPU 之間不必複製 |
| **`float64`** | 不支援 | 支援 | 支援 | 只能在 CPU 上用 |
| **套件支援** | PyTorch 大部分功能；只支援 CUDA 的擴充套件不能用 | 最完整，多數論文與 kernel 都優先支援 | 幾乎都能跑，只是慢 | 較少，以 Apple 平台為主，例如 `mlx-lm` |
| **適合** | 做原型、除錯、小規模訓練 | 大模型、多 GPU、正式訓練 | 極小模型、除錯、雙精度運算 | 在 Mac 本機跑 LLM 或微調 LLM |

Mac 最大的優勢是記憶體：GPU 可以動用大部分的系統記憶體，所以大記憶體的 Mac 能載入消費級 Nvidia 顯卡塞不下的模型。不過塞得下不等於跑得快。

另外，MPS 用的是 GPU，不是 Mac 的 Neural Engine（NPU）。想把訓練好的模型放到 Neural Engine 上執行，要先轉成 Core ML 格式。

## MPS GPU 比 CPU 快多少？

**在我的測試裡，跑卷積網路時 MPS 的速度是 CPU 的 3 倍多；但模型非常小的時候，MPS 反而慢了約 3 倍。** 測試環境是無風扇的 M5 MacBook Air 與 PyTorch 2.16.0，用合成資料量測完整的訓練步驟（forward、backward、更新參數），每個數字都是暖機後三次短測的中位數。

| 模型與 Batch | CPU 每步 | MPS 每步 | MPS 相對 CPU |
|---|---|---|---|
| MNIST 等級的 CNN，Batch 64 | 9.93 ms | 2.72 ms | 快 3.7 倍 |
| ResNet-18，224×224，Batch 32 | 544 ms | 164 ms | 快 3.3 倍 |
| 兩層 MLP，隱藏層 32，Batch 32 | 0.09 ms | 0.27 ms | **慢** 3 倍 |

最後一列說明了為什麼常有人問「MPS 怎麼比 CPU 還慢」。每次把運算送上 GPU 都有一筆固定的啟動成本，運算本身太小時，時間幾乎都花在這筆成本上。把 Batch 或模型加大，成本才攤得掉。另外這些都是短時間測試，沒有風扇的筆電長時間跑下來，溫度升高後可能會更慢。

### 初版的 M1 測試數據

作為對照，這是初版文章在 2020 年的 M1 MacBook Air 上量到的結果，用的是 [pytorch/examples 的 MNIST 範例](https://github.com/pytorch/examples/blob/main/mnist/main.py)，Batch Size 為 64：

{{< image src="training-time-mnist.jpg" alt="長條圖比較 MNIST 訓練中 M1 CPU 與 M1 GPU 每個 Epoch 所花費的時間，GPU 明顯較短" caption="Training Time of M1 CPU vs M1 GPU on MNIST" >}}

一個 Epoch 在 CPU 上約 28.96 秒，在 GPU 上約 18.26 秒，**減少了 36.95%**。這個數字包含讀取資料的時間，上面的表格則沒有，所以兩者不能直接比較。

[Sebastian Raschka](https://sebastianraschka.com/blog/2022/pytorch-m1-gpu.html) 當時做過規模更大的測試，在多種硬體上用 CIFAR-10 訓練 VGG16。以 M1 Pro 來看，GPU 的訓練時間比 CPU **減少了 44.54%**：

{{< image src="vgg16-cifar10-benchmark.jpg" alt="長條圖比較不同硬體裝置上以 CIFAR-10 訓練 VGG16 所需的時間，包含 M1 CPU、M1 GPU 與其他裝置" caption="VGG16 on CIFAR10 [source: sebastianraschka.com]" >}}

## MPS 記憶體不足怎麼辦：PYTORCH_MPS_HIGH_WATERMARK_RATIO

**`PYTORCH_MPS_HIGH_WATERMARK_RATIO` 決定 PyTorch 在 Mac GPU 上最多能配置多少記憶體，數值是 Metal 建議上限的倍數，預設為 1.7。設成 `0.0` 會取消上限，也許能避開記憶體不足的錯誤，但也可能讓整台 Mac 當掉。**

大家會注意到它，通常是因為錯誤訊息自己提到了：

```
RuntimeError: MPS backend out of memory (MPS allocated: ..., max allowed: ...).
Use PYTORCH_MPS_HIGH_WATERMARK_RATIO=0.0 to disable upper limit for memory
allocations (may cause system failure).
```

想知道這個倍數在自己的機器上代表多少，可以這樣查：

```python
import torch

print(torch.mps.recommended_max_memory() / 1e9)    # Metal 建議的上限（GB）
print(torch.mps.driver_allocated_memory() / 1e9)   # 目前這個程式占用的量（GB）
```

我這台 24 GB 的 Mac 顯示約 19.1 GB。照預設的 1.7 倍計算，上限大約是 32 GB，比實體記憶體還大。所以通常還沒等到 PyTorch 報錯，Mac 就已經開始把資料換到硬碟，速度慢到像當機。**如果訓練突然慢了好幾倍，先懷疑記憶體。**

| 設定 | 效果 | 適合的情況 |
|---|---|---|
| 不設定（1.7） | 可能超過實體記憶體而開始 swap | 大多數情況都可以 |
| `0.0` | 完全沒有上限 | 只差一點點就能跑完時的最後手段，記得先存檔 |
| 低於 1.4，例如 `0.8` | 提早報錯，而不是一路 swap | 多人共用的機器、長時間無人看管的訓練 |

### 出現「invalid low watermark ratio 1.4」

想調低上限的話，有一個陷阱。下面這行在 PyTorch 2.16.0 上會直接出錯：

```bash
PYTORCH_MPS_HIGH_WATERMARK_RATIO=0.8 python train.py
# RuntimeError: invalid low watermark ratio 1.4
```

原因是還有另一個設定 `PYTORCH_MPS_LOW_WATERMARK_RATIO`，代表 PyTorch 從哪個用量開始設法釋放記憶體。它在 Apple Silicon 上預設為 1.4，而且不能高於 high ratio，所以兩個要一起調低：

```bash
PYTORCH_MPS_HIGH_WATERMARK_RATIO=0.8 PYTORCH_MPS_LOW_WATERMARK_RATIO=0.6 python train.py
```

這些變數要在 Python 啟動之前，先在 shell 裡設定好。完整定義可以看 [MPS 環境變數官方文件](https://docs.pytorch.org/docs/2.16/mps_environment_variables.html)。

### 取消上限之前，先試這些

1. Batch Size 減半，再用 Gradient Accumulation 維持等效的 Batch Size。
2. 用 `torch.autocast` 開啟 `bfloat16` 或 `float16` 混合精度。
3. 驗證階段包在 `torch.no_grad()` 裡；記錄 loss 時存 `loss.item()`，不要一直留著 `loss` 本身。
4. 關掉瀏覽器等吃記憶體的 App，它們和 GPU 用的是同一塊記憶體。
5. 在不同階段之間呼叫 `torch.mps.empty_cache()`。它會歸還快取，但救不了你還在引用的 Tensor。

## 其他常見的 MPS 錯誤

**「Cannot convert a MPS Tensor to float64 dtype」**：Metal 沒有雙精度型別，所以 MPS 完全放不了 `float64`。來源多半是 NumPy 陣列，因為它預設就是 `float64`。搬上 GPU 之前先轉型：`torch.from_numpy(a).float().to("mps")`。

**「The operator ... is not currently implemented for the MPS device」**：執行時加上 `PYTORCH_ENABLE_MPS_FALLBACK=1`，PyTorch 就會把那個運算丟回 CPU。如果它剛好在最常執行的迴圈裡，每次都要來回搬資料，速度會明顯變慢。這個設定對上面的 `float64` 錯誤沒有用。

**Loss 變成 NaN，或結果和 CPU 不一樣**：固定 seed，拿同一個 Batch 在兩種裝置上各跑一次，逐層比對。如果 CPU 正確、MPS 錯誤，先升級 PyTorch，這類問題有很多已經在後續版本修掉了。

**`DataLoader` 設定 `num_workers > 0` 就出錯**：macOS 啟動 worker 時會重新 import 你的程式，所以訓練程式碼要放在 `if __name__ == "__main__":` 底下。

## 常見問題（FAQ）

### 一定要 M1 嗎？比較新的晶片可以用嗎？

任何 Apple Silicon 晶片都可以，程式碼也完全相同。不管是哪一代，裝置名稱都是 `"mps"`。

### Mac 可以用 CUDA 嗎？

不行。CUDA 需要 Nvidia 的 GPU，而 Apple Silicon Mac 沒辦法使用。建議照上面的寫法自動選擇裝置，平常用 MPS 開發，需要大規模訓練時再換到雲端 GPU。

### Intel Mac 還能用 PyTorch 嗎？

新版不行。PyTorch 在 2.2 版之後就不再提供 Intel macOS 的 wheel，所以 Intel Mac 只能用舊版，或改連遠端機器。

## 結論

在 Apple Silicon 上用 PyTorch 已經不需要特別步驟：準備 macOS 15 以上與 arm64 版的 Python 3.11 以上，執行 `pip install torch torchvision`，再把裝置設成 `"mps"` 就好。卷積網路與較大的模型會明顯加速，極小的模型則不會；遇到記憶體問題時，先減少用量，再考慮動 watermark。

不過老實說，我還是不會拿筆電當訓練的主力。長時間滿載會發熱降速，Nvidia GPU 的套件支援也完整得多。拿來除錯、跑小實驗倒是非常順手。環境裝好之後，可以試著訓練一個實際的模型，例如[用 PyTorch 打造 ResNet 圖片分類器](../pytorch-resnet-image-classifier/)。
