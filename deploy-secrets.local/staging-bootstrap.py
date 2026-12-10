"""One-shot staging bootstrap — do not commit secrets. Gitignored via deploy-secrets.local/."""
import os
import sys

import paramiko

host = os.environ["OMNI_STAGING_HOST"]
user = os.environ["OMNI_STAGING_USER"]
password = os.environ["OMNI_STAGING_PASS"]
pub = os.environ["OMNI_SSH_PUB"].strip()

c = paramiko.SSHClient()
c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
c.connect(host, username=user, password=password, timeout=30, allow_agent=False, look_for_keys=False)


def run(cmd: str, t: int = 600) -> tuple[int, str]:
    print(">>", cmd[:140], flush=True)
    _, o, e = c.exec_command(cmd, timeout=t)
    out = o.read().decode("utf-8", "replace")
    err = e.read().decode("utf-8", "replace")
    code = o.channel.recv_exit_status()
    if out:
        print(out[-4000:] if len(out) > 4000 else out, flush=True)
    if err and code != 0:
        print("ERR", err[-2000:], flush=True)
    print("exit", code, flush=True)
    return code, out


run("mkdir -p /root/.ssh && chmod 700 /root/.ssh")
sftp = c.open_sftp()
try:
    with sftp.file("/root/.ssh/authorized_keys", "a+") as f:
        f.seek(0)
        existing = f.read().decode("utf-8", "replace")
        if pub not in existing:
            f.write(("\n" if existing and not existing.endswith("\n") else "") + pub + "\n")
            print("KEY_ADDED", flush=True)
        else:
            print("KEY_ALREADY", flush=True)
finally:
    sftp.close()
run("chmod 600 /root/.ssh/authorized_keys")

code, out = run("command -v docker >/dev/null && echo HAS_DOCKER || echo NO_DOCKER")
if "NO_DOCKER" in out:
    run("apt-get update -y", t=300)
    run(
        "DEBIAN_FRONTEND=noninteractive apt-get install -y ca-certificates curl gnupg",
        t=300,
    )
    run(
        "install -m 0755 -d /etc/apt/keyrings && "
        "curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc && "
        "chmod a+r /etc/apt/keyrings/docker.asc",
        t=120,
    )
    run(
        'bash -lc \'echo "deb [arch=$(dpkg --print-architecture) '
        "signed-by=/etc/apt/keyrings/docker.asc] "
        "https://download.docker.com/linux/ubuntu "
        '$(. /etc/os-release && echo $VERSION_CODENAME) stable" '
        "> /etc/apt/sources.list.d/docker.list'",
        t=60,
    )
    run("apt-get update -y", t=300)
    run(
        "DEBIAN_FRONTEND=noninteractive apt-get install -y "
        "docker-ce docker-ce-cli containerd.io docker-compose-plugin",
        t=600,
    )
    run("systemctl enable --now docker")

run("docker --version; docker compose version")
run("mkdir -p /opt/omni-group")
# confirm nexora still listening
run("ss -tlnp | grep -E ':80|:443|:8000' || true")
c.close()
print("SETUP_OK", flush=True)
sys.exit(0)
