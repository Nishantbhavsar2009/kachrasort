"""Download the openly licensed (MIT) garbage-classification dataset (parquet export of
omasteam/waste-garbage-management-dataset on Hugging Face) into a git-ignored directory.
Usage: python training/01_download.py <data_dir>"""
import sys, urllib.request, pathlib
out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
base = "https://huggingface.co/api/datasets/omasteam/waste-garbage-management-dataset/parquet/default/train/"
for i in (0, 1):
    urllib.request.urlretrieve(f"{base}{i}.parquet", out / f"train_{i}.parquet"); print("got", i)
