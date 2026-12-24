from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

project = Path(__file__).resolve().parent.parent
workspace = project.parent
output = workspace / "留迹-完善版全功能Demo.zip"

root_files = [
    ".gitignore",
    "README.md",
    "留迹-后续开发与完善需求文档.md",
    "components.json",
    "eslint.config.js",
    "index.html",
    "package-lock.json",
    "package.json",
    "postcss.config.js",
    "tailwind.config.js",
    "tsconfig.app.json",
    "tsconfig.json",
    "tsconfig.node.json",
    "vite.config.ts",
]

files = [project / name for name in root_files]
for directory in ["src", "public", "dist", "scripts"]:
    files.extend(path for path in (project / directory).rglob("*") if path.is_file())

files.extend(path for path in (project / "backend-integration").glob("*.md") if path.is_file())
files.append(project / "backend-integration" / "liuji-backend-source.zip")

verification = project / "verification" / "campus"
files.extend(
    path
    for path in verification.rglob("*")
    if path.is_file()
    and not path.name.startswith("failure")
    and not path.name.startswith("public-")
)

for path in files:
    if not path.is_file():
        raise FileNotFoundError(path)
    if path.is_symlink():
        raise ValueError(f"拒绝打包符号链接：{path}")
    relative = path.relative_to(project).as_posix()
    lowered = relative.lower()
    if lowered == ".env" or lowered.endswith("/.env") or ".env." in lowered:
        raise ValueError(f"拒绝打包环境文件：{relative}")
    if any(part in {"node_modules", ".tools", ".git"} for part in path.parts):
        raise ValueError(f"拒绝打包开发或敏感目录：{relative}")
    if relative.startswith("backend-integration/") and relative.endswith(".json"):
        raise ValueError(f"拒绝打包调试消息：{relative}")

with ZipFile(output, "w", ZIP_DEFLATED) as archive:
    for path in sorted(set(files)):
        archive.write(path, f"liuji/{path.relative_to(project).as_posix()}")

with ZipFile(output) as archive:
    bad = archive.testzip()
    if bad:
        raise ValueError(f"ZIP 校验失败：{bad}")
    names = archive.namelist()
    required = [
        "liuji/README.md",
        "liuji/src/App.tsx",
        "liuji/dist/index.html",
        "liuji/backend-integration/liuji-backend-source.zip",
        "liuji/verification/campus/验收报告.md",
    ]
    for name in required:
        if name not in names:
            raise ValueError(f"交付包缺少：{name}")
    forbidden = [
        name
        for name in names
        if "/.tools/" in name
        or "/node_modules/" in name
        or name.endswith("/.env")
        or "backend-chat" in name
        or "/failure" in name
    ]
    if forbidden:
        raise ValueError(f"交付包含排除项：{forbidden}")

print(f"{output}\n{output.stat().st_size} bytes\n{len(files)} files")
