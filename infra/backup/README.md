# Restic Backup Scripts for my-second-brain

Production-ready backup and restore scripts for Postgres and Neo4j databases using Restic.

## Features

- **Automated backups** with comprehensive error handling
- **Retention policies** (7 daily, 4 weekly, 12 monthly, 2 yearly)
- **Repository integrity checks** after each backup
- **Detailed logging** with automatic log rotation
- **Safe restore** with confirmation prompts
- **Email notifications** (optional)
- **Systemd integration** for scheduled backups

## Prerequisites

Install required tools:

```bash
# Restic
sudo apt-get install restic

# PostgreSQL client tools
sudo apt-get install postgresql-client

# Neo4j client tools (cypher-shell)
# Download from: https://neo4j.com/deployment-center/
# Or use the one bundled in Neo4j Docker container

# Optional: Mail utilities for notifications
sudo apt-get install mailutils
```

## Setup

### 1. Configure Environment

Copy the example environment file and configure it:

```bash
cd infra/backup
cp .env.example .env
nano .env
```

Required configuration:

```bash
# Restic repository (examples)
RESTIC_REPOSITORY=s3:s3.amazonaws.com/my-bucket/my-second-brain
# or local: RESTIC_REPOSITORY=/mnt/backup/my-second-brain
# or Backblaze B2: RESTIC_REPOSITORY=b2:bucket-name:path

# Restic password (keep secure!)
RESTIC_PASSWORD=your-secure-password-here

# Database credentials (match docker-compose.yml)
POSTGRES_PASSWORD=your-postgres-password
NEO4J_PASSWORD=your-neo4j-password
```

### 2. Initialize Restic Repository

Initialize the Restic repository (one-time setup):

```bash
source .env
restic init
```

### 3. Make Scripts Executable

```bash
chmod +x backup-*.sh restore-*.sh
```

## Usage

### Manual Backups

**Backup Postgres only:**
```bash
./backup-postgres.sh
```

**Backup Neo4j only:**
```bash
./backup-neo4j.sh
```

**Backup everything:**
```bash
./backup-all.sh
```

### Restore Operations

**Restore Postgres (latest backup):**
```bash
./restore-postgres.sh
```

**Restore Postgres (specific snapshot):**
```bash
# List snapshots first
restic snapshots --tag postgres

# Restore specific snapshot
./restore-postgres.sh abc123def
```

**Restore Neo4j (latest backup):**
```bash
./restore-neo4j.sh
```

**Restore Neo4j (specific snapshot):**
```bash
# List snapshots first
restic snapshots --tag neo4j

# Restore specific snapshot
./restore-neo4j.sh xyz789abc
```

### Automated Backups with Systemd

Create systemd service and timer:

**Service file:** `/etc/systemd/system/my-second-brain-backup.service`

```ini
[Unit]
Description=my-second-brain Backup Service
After=network.target docker.service
Requires=docker.service

[Service]
Type=oneshot
User=root
WorkingDirectory=/path/to/my-second-brain/infra/backup
ExecStart=/path/to/my-second-brain/infra/backup/backup-all.sh
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
```

**Timer file:** `/etc/systemd/system/my-second-brain-backup.timer`

```ini
[Unit]
Description=Daily Backup for my-second-brain
Requires=my-second-brain-backup.service

[Timer]
OnCalendar=daily
OnCalendar=02:00
Persistent=true

[Install]
WantedBy=timers.target
```

Enable and start the timer:

```bash
sudo systemctl daemon-reload
sudo systemctl enable my-second-brain-backup.timer
sudo systemctl start my-second-brain-backup.timer

# Check status
sudo systemctl status my-second-brain-backup.timer
sudo systemctl list-timers
```

### Cron Alternative

Add to crontab (`crontab -e`):

```cron
# Daily backup at 2:00 AM
0 2 * * * /path/to/my-second-brain/infra/backup/backup-all.sh

# Weekly verification on Sundays at 3:00 AM
0 3 * * 0 restic check --read-data
```

## Restic Commands

### List Snapshots

```bash
# All snapshots
restic snapshots

# Postgres only
restic snapshots --tag postgres

# Neo4j only
restic snapshots --tag neo4j

# Specific date
restic snapshots --tag postgres --tag 2025-12-10
```

### Check Repository

```bash
# Quick check
restic check

# Comprehensive check (reads all data)
restic check --read-data
```

### Repository Statistics

```bash
restic stats --mode raw-data
```

### Manually Forget/Prune

```bash
# Apply retention policy
restic forget \
  --keep-daily 7 \
  --keep-weekly 4 \
  --keep-monthly 12 \
  --keep-yearly 2 \
  --prune

# Remove specific snapshot
restic forget <snapshot-id>
```

### Mount Repository (for browsing)

```bash
# Mount to browse files
mkdir /tmp/restic-mount
restic mount /tmp/restic-mount

# In another terminal, browse files
ls /tmp/restic-mount/snapshots/

# Unmount when done
fusermount -u /tmp/restic-mount
```

## Backup Strategy

### What Gets Backed Up

- **Postgres**: Full database dump (custom format, compressed)
- **Neo4j**: Cypher export or neo4j-admin dump (compressed)

### What's NOT Backed Up

- **Qdrant vectors**: Too large, can be regenerated from source data
- **Application code**: Stored in Git
- **Docker images**: Can be rebuilt from Dockerfiles
- **Temporary files**: Logs, cache, etc.

### Retention Policy

| Period | Kept |
|--------|------|
| Daily | Last 7 days |
| Weekly | Last 4 weeks |
| Monthly | Last 12 months |
| Yearly | Last 2 years |

## Storage Backends

Restic supports multiple backends:

### Local Filesystem
```bash
RESTIC_REPOSITORY=/mnt/backup/my-second-brain
```

### Amazon S3
```bash
RESTIC_REPOSITORY=s3:s3.amazonaws.com/bucket-name/path
AWS_ACCESS_KEY_ID=your-key
AWS_SECRET_ACCESS_KEY=your-secret
```

### Backblaze B2
```bash
RESTIC_REPOSITORY=b2:bucket-name:path
B2_ACCOUNT_ID=your-account-id
B2_ACCOUNT_KEY=your-account-key
```

### SFTP
```bash
RESTIC_REPOSITORY=sftp:user@host:/path/to/repo
```

### REST Server
```bash
RESTIC_REPOSITORY=rest:http://localhost:8000/
```

## Monitoring

### Check Backup Success

```bash
# View recent backup logs
tail -f /var/log/backup/backup_all_*.log

# Check systemd service status
sudo systemctl status my-second-brain-backup.service

# View systemd logs
sudo journalctl -u my-second-brain-backup.service -n 50
```

### Email Notifications

Configure in `.env`:

```bash
NOTIFICATION_EMAIL=admin@example.com
SMTP_SERVER=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your-email@gmail.com
SMTP_PASSWORD=your-app-password
```

## Disaster Recovery

### Full System Restore

1. **Setup fresh infrastructure:**
   ```bash
   cd infra
   docker-compose up -d postgres neo4j
   ```

2. **Restore Postgres:**
   ```bash
   cd backup
   ./restore-postgres.sh
   ```

3. **Restore Neo4j:**
   ```bash
   ./restore-neo4j.sh
   ```

4. **Verify data integrity:**
   ```bash
   # Check Postgres
   psql -h localhost -U postgres -d my_second_brain -c "SELECT count(*) FROM highlights;"

   # Check Neo4j
   cypher-shell -a neo4j://localhost:7687 -u neo4j -p password \
     "MATCH (n) RETURN count(n) AS nodes;"
   ```

5. **Rebuild Qdrant vectors:**
   ```bash
   # Trigger re-indexing via API
   curl -X POST http://localhost:3000/api/index/rebuild
   ```

## Security

### Password Security

- **Never commit `.env` file to Git**
- Use strong, unique passwords for `RESTIC_PASSWORD`
- Consider using a password manager or secrets vault
- Rotate passwords periodically

### Repository Security

- Backups are **encrypted** with Restic password
- Enable MFA on cloud storage accounts
- Restrict access to backup scripts (chmod 700)
- Store `.env` with restricted permissions (chmod 600)

### Best Practices

```bash
# Secure the backup directory
chmod 700 /path/to/backup
chmod 600 /path/to/backup/.env

# Run backups as dedicated user (not root if possible)
sudo useradd -r -s /bin/false backup-user
sudo chown -R backup-user:backup-user /path/to/backup
```

## Troubleshooting

### Backup Fails: "pg_dump: command not found"

Install PostgreSQL client tools:
```bash
sudo apt-get install postgresql-client
```

### Backup Fails: "cypher-shell: command not found"

Install Neo4j client tools or use Docker:
```bash
# Use Docker Neo4j container
docker exec neo4j cypher-shell -u neo4j -p password "MATCH (n) RETURN n"
```

### Restore Fails: "Database is being accessed by other users"

Stop the application before restoring:
```bash
cd infra
docker-compose stop api workflows worker
./backup/restore-postgres.sh
docker-compose start api workflows worker
```

### Restic Repository Locked

If backup script crashes, the repository may be locked:
```bash
restic unlock
```

### Out of Space

Check Restic repository size and prune:
```bash
restic stats
restic forget --keep-daily 3 --prune
```

## Testing

Test backup and restore in development:

```bash
# 1. Backup current state
./backup-all.sh

# 2. Make some changes to databases
# ... modify data ...

# 3. Restore from backup
./restore-postgres.sh
./restore-neo4j.sh

# 4. Verify data matches backup
```

## Performance

### Backup Duration

Typical backup times (estimates):

- **Postgres (1GB)**: ~2-5 minutes
- **Neo4j (500MB)**: ~1-3 minutes
- **Restic upload (S3)**: Depends on bandwidth

### Optimization

- Run backups during low-traffic periods (2-4 AM)
- Use compression (`gzip -9` for maximum compression)
- Enable Restic caching for faster operations
- Use local storage for faster backups, sync to cloud periodically

## License

Same as parent project.

## Support

For issues or questions, see the main project documentation or create an issue in the repository.
