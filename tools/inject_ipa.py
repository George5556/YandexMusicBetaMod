#!/usr/bin/env python3
"""Вшивает dylib в IPA (thin arm64 Mach-O) без сдвига данных и пересобирает архив."""

import argparse
import os
import struct
import sys
import time
import zipfile

LC_LOAD_DYLIB = 0xC
MH_MAGIC_64 = 0xFEEDFACF
CPU_TYPE_ARM64 = 0x0100000C
DYLIB_INSTALL_PATH = b"@executable_path/Frameworks/MapleTweak.dylib\0"


def align8(value: int) -> int:
    return (value + 7) & ~7


def parse_load_commands(binary: bytes):
    magic, cputype, _, _, ncmds, sizeofcmds, _, _ = struct.unpack_from("<IiiIIIII", binary, 0)

    if magic != MH_MAGIC_64:
        raise SystemExit(f"not a thin 64-bit Mach-O: magic=0x{magic:08X}")
    if cputype != CPU_TYPE_ARM64:
        raise SystemExit(f"not arm64: cputype=0x{cputype:08X}")

    offset = 32
    first_section = None

    for _ in range(ncmds):
        cmd, cmdsize = struct.unpack_from("<II", binary, offset)
        if cmdsize <= 0:
            raise SystemExit("broken load command")
        if cmd == 0x19:  # LC_SEGMENT_64
            nsects = struct.unpack_from("<I", binary, offset + 64)[0]
            sect = offset + 72
            for _ in range(nsects):
                file_off = struct.unpack_from("<I", binary, sect + 48)[0]
                if file_off and (first_section is None or file_off < first_section):
                    first_section = file_off
                sect += 80
        offset += cmdsize

    return ncmds, sizeofcmds, first_section, offset


def make_dylib_command() -> bytes:
    name_len = len(DYLIB_INSTALL_PATH)
    cmdsize = align8(24 + name_len)
    header = struct.pack(
        "<IIIIII",
        LC_LOAD_DYLIB,
        cmdsize,
        24,          # offset of the install name inside the command
        0,           # timestamp
        0x00010000,  # current version 1.0
        0x00010000,  # compatibility version 1.0
    )
    body = header + DYLIB_INSTALL_PATH
    return body + b"\0" * (cmdsize - len(body))


def inject_binary(binary: bytes) -> bytes:
    ncmds, sizeofcmds, first_section, commands_end = parse_load_commands(binary)
    if first_section is None:
        raise SystemExit("no sections found")

    slack = first_section - (32 + sizeofcmds)
    command = make_dylib_command()

    if len(command) > slack:
        raise SystemExit(f"not enough header slack: need {len(command)}, have {slack}")

    insert_at = 32 + sizeofcmds
    patched = bytearray(binary)
    patched[insert_at:insert_at + len(command)] = command
    struct.pack_into("<I", patched, 16, ncmds + 1)
    struct.pack_into("<I", patched, 20, sizeofcmds + len(command))

    # Проверяем, что команда читается обратно.
    check_ncmds, check_size, _, _ = parse_load_commands(bytes(patched))
    if check_ncmds != ncmds + 1 or check_size != sizeofcmds + len(command):
        raise SystemExit("load command patch failed verification")

    return bytes(patched)


def find_app(names):
    app = next((n for n in names if n.startswith("Payload/") and n.count("/") == 2 and n.endswith(".app/")), None)
    if not app:
        raise SystemExit("Payload/*.app not found in IPA")
    return app


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("ipa")
    parser.add_argument("dylib")
    parser.add_argument("out")
    parser.add_argument("--background", default=None)
    parser.add_argument("--executable", default=None)
    args = parser.parse_args()

    if not os.path.isfile(args.ipa):
        raise SystemExit(f"IPA not found: {args.ipa}")
    if not os.path.isfile(args.dylib):
        raise SystemExit(f"dylib not found: {args.dylib}")

    with zipfile.ZipFile(args.ipa) as src:
        names = src.namelist()
        app_dir = find_app(names)

        exec_name = args.executable
        if not exec_name:
            info_name = app_dir + "Info.plist"
            exec_name = read_plist_executable(src.read(info_name)) if info_name in names else "Maple"

        binary_name = app_dir + exec_name
        if binary_name not in names:
            raise SystemExit(f"executable not found: {binary_name}")

        binary = src.read(binary_name)
        patched = inject_binary(binary)

        dylib_dest = app_dir + "Frameworks/MapleTweak.dylib"
        background_dest = app_dir + "mod-background.jpg"

        with zipfile.ZipFile(args.out, "w", zipfile.ZIP_DEFLATED) as dst:
            for info in src.infolist():
                if info.filename == dylib_dest:
                    continue
                if args.background and info.filename == background_dest:
                    continue

                data = src.read(info.filename)
                if info.filename == binary_name:
                    data = patched
                dst.writestr(info, data)

            add_file(dst, dylib_dest, open(args.dylib, "rb").read())
            if args.background:
                with open(args.background, "rb") as handle:
                    add_file(dst, background_dest, handle.read())

    verify(args.out, binary_name, dylib_dest, DYLIB_INSTALL_PATH.rstrip(b"\0").decode())
    print(f"OK: {args.out}")


def read_plist_executable(data: bytes) -> str:
    import plistlib

    info = plistlib.loads(data)
    return info.get("CFBundleExecutable") or "Maple"


def add_file(zf: zipfile.ZipFile, name: str, data: bytes):
    info = zipfile.ZipInfo(name, time.localtime()[:6])
    info.external_attr = 0o644 << 16
    info.compress_type = zipfile.ZIP_DEFLATED
    zf.writestr(info, data)


def verify(path: str, binary_name: str, dylib_name: str, dylib_path: str):
    with zipfile.ZipFile(path) as zf:
        names = set(zf.namelist())
        if dylib_name not in names:
            raise SystemExit("verification failed: dylib missing from IPA")
        binary = zf.read(binary_name)

    ncmds, _, _, _ = parse_load_commands(binary)
    if dylib_path.encode() not in binary:
        raise SystemExit("verification failed: LC_LOAD_DYLIB not found")

    print(f"verified: ncmds={ncmds}, dylib={dylib_name}")


if __name__ == "__main__":
    main()
