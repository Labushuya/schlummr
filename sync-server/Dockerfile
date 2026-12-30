FROM python:3.15-alpine
# /built hält fest, wann das Grundsystem zuletzt erneuert wurde. Die App erinnert daran, wenn es zu alt wird.
RUN adduser -D -u 10001 schlummr && mkdir /data && chown schlummr /data && date +%s > /built
COPY server.py /server.py
USER schlummr
ENV SCHLUMMR_DB=/data/schlummr.db SCHLUMMR_PORT=8787
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=60s --timeout=5s --start-period=10s CMD wget -qO- http://127.0.0.1:8787/health || exit 1
CMD ["python3", "-u", "/server.py"]
