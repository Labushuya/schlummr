FROM python:3.13-alpine
RUN adduser -D -u 10001 schlummr && mkdir /data && chown schlummr /data
COPY server.py /server.py
USER schlummr
ENV SCHLUMMR_DB=/data/schlummr.db SCHLUMMR_PORT=8787
VOLUME /data
EXPOSE 8787
HEALTHCHECK CMD wget -qO- http://127.0.0.1:8787/health || exit 1
CMD ["python3", "-u", "/server.py"]
