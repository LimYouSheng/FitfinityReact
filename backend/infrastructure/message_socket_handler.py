"""API Gateway and DynamoDB Streams handler. No database or application credentials."""

import hashlib
import os
import re
import time

import boto3
from botocore.exceptions import ClientError


def key(pk, sk="event"):
    return {"pk": {"S": pk}, "sk": {"S": sk}}


def route(event, table, now):
    context = event["requestContext"]
    if context["apiId"] != os.environ["API_ID"] or context["stage"] != "live":
        return {"statusCode": 403}
    connection = context["connectionId"]
    reverse = key("connection#" + connection)
    if context["routeKey"] == "$disconnect":
        row = table.delete_item(Key=reverse, ReturnValues="ALL_OLD").get("Attributes")
        if row:
            table.delete_item(Key=key(row["channel"]["S"], connection))
        return {"statusCode": 200}
    if context["routeKey"] != "$connect":
        return {"statusCode": 403}
    headers = {k.lower(): v for k, v in (event.get("headers") or {}).items()}
    protocol = re.fullmatch(
        r"fitfinity-v1,\s*ticket\.([A-Za-z0-9_-]{43})", headers.get("sec-websocket-protocol", "")
    )
    if headers.get("origin") != os.environ["PORTAL_ORIGIN"] or not protocol:
        return {"statusCode": 403}
    digest = hashlib.sha256(protocol[1].encode()).hexdigest()
    # Atomic consumption rejects replay. TTL cleanup is asynchronous.
    row = table.delete_item(Key=key("ticket#" + digest), ReturnValues="ALL_OLD").get("Attributes")
    if not row or int(row["expires"]["N"]) <= now:
        return {"statusCode": 403}
    channel = "session#" + row["channel"]["S"]
    expiry = {"N": str(now + 7200)}
    table.put_item(Item={**reverse, "channel": {"S": channel}, "expires": expiry})
    table.put_item(Item={**key(channel, connection), "expires": expiry})
    return {"statusCode": 200, "headers": {"Sec-WebSocket-Protocol": "fitfinity-v1"}}


def wake(records, table, gateway, now):
    channels = set()
    for record in records:
        item = record["dynamodb"].get("NewImage", {})
        if (
            record["eventName"] == "INSERT"
            and item.get("pk", {}).get("S", "").startswith("wake#")
            and int(item["expires"]["N"]) > now
        ):
            channels.update(item["channels"]["SS"])
    for channel in channels:
        request = dict(
            KeyConditionExpression="pk = :pk",
            ConsistentRead=True,
            ExpressionAttributeValues={":pk": {"S": "session#" + channel}},
        )
        while True:
            page = table.query(**request)
            for row in page["Items"]:
                if int(row["expires"]["N"]) <= now:
                    continue
                connection = row["sk"]["S"]
                try:
                    gateway.post_to_connection(ConnectionId=connection, Data=b"messages")
                except ClientError as exc:
                    if exc.response["ResponseMetadata"]["HTTPStatusCode"] != 410:
                        raise
                    table.delete_item(Key=key("session#" + channel, connection))
                    table.delete_item(Key=key("connection#" + connection))
            if not page.get("LastEvaluatedKey"):
                break
            request["ExclusiveStartKey"] = page["LastEvaluatedKey"]


class Table:
    def __init__(self):
        self.client = boto3.client("dynamodb")

    def __getattr__(self, name):
        def call(**kwargs):
            return getattr(self.client, name)(TableName=os.environ["TABLE"], **kwargs)

        return call


def handler(event, context):
    now = int(time.time())
    table = Table()
    if "Records" in event:
        gateway = boto3.client("apigatewaymanagementapi", endpoint_url=os.environ["MANAGEMENT"])
        wake(event["Records"], table, gateway, now)
        return
    return route(event, table, now)
