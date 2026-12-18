"""Render a separate, opt-in CloudFormation stack. Never call AWS."""

import json
from pathlib import Path


def template():
    resources = {}

    def add(name, kind, **properties):
        resources[name] = {"Type": "AWS::" + kind, "Properties": properties}
        return {"Ref": name}

    def sub(value):
        return {"Fn::Sub": value}

    def attr(name, value):
        return {"Fn::GetAtt": [name, value]}

    def allow(actions, resource):
        return {"Effect": "Allow", "Action": actions, "Resource": resource}

    def policy(*statements):
        return {"Version": "2012-10-17", "Statement": list(statements)}

    api = add(
        "Socket",
        "ApiGatewayV2::Api",
        Name=sub("${AWS::StackName}-messages"),
        ProtocolType="WEBSOCKET",
        RouteSelectionExpression="$request.body.action",
    )
    table = add(
        "Connections",
        "DynamoDB::Table",
        TableName=sub("fitfinity-live-${Socket}"),
        BillingMode="PAY_PER_REQUEST",
        AttributeDefinitions=[{"AttributeName": n, "AttributeType": "S"} for n in ("pk", "sk")],
        KeySchema=[
            {"AttributeName": "pk", "KeyType": "HASH"},
            {"AttributeName": "sk", "KeyType": "RANGE"},
        ],
        TimeToLiveSpecification={"AttributeName": "expires", "Enabled": True},
        StreamSpecification={"StreamViewType": "NEW_IMAGE"},
    )
    name = sub("fitfinity-live-${Socket}")
    add(
        "Logs",
        "Logs::LogGroup",
        LogGroupName=sub("/aws/lambda/fitfinity-live-${Socket}"),
        RetentionInDays=7,
    )
    principal = {"Service": "lambda.amazonaws.com"}
    invoke = "arn:${AWS::Partition}:execute-api:${AWS::Region}:${AWS::AccountId}:${Socket}/live/"
    add(
        "HandlerRole",
        "IAM::Role",
        AssumeRolePolicyDocument=policy(
            {"Effect": "Allow", "Action": "sts:AssumeRole", "Principal": principal}
        ),
        Policies=[
            {
                "PolicyName": "LiveMessaging",
                "PolicyDocument": policy(
                    allow(["logs:CreateLogStream", "logs:PutLogEvents"], attr("Logs", "Arn")),
                    allow(
                        ["dynamodb:Query", "dynamodb:DeleteItem", "dynamodb:PutItem"],
                        attr("Connections", "Arn"),
                    ),
                    allow(
                        [
                            "dynamodb:DescribeStream",
                            "dynamodb:GetRecords",
                            "dynamodb:GetShardIterator",
                            "dynamodb:ListStreams",
                        ],
                        attr("Connections", "StreamArn"),
                    ),
                    allow("execute-api:ManageConnections", sub(invoke + "POST/@connections/*")),
                ),
            }
        ],
    )
    management = sub("https://${Socket}.execute-api.${AWS::Region}.${AWS::URLSuffix}/live")
    function = add(
        "Handler",
        "Lambda::Function",
        FunctionName=name,
        Runtime="python3.12",
        Role=attr("HandlerRole", "Arn"),
        Handler="index.handler",
        MemorySize=256,
        Timeout=25,
        Code={"ZipFile": Path(__file__).with_name("message_socket_handler.py").read_text()},
        Environment={
            "Variables": {
                "TABLE": table,
                "PORTAL_ORIGIN": {"Ref": "PortalOrigin"},
                "API_ID": api,
                "MANAGEMENT": management,
            }
        },
    )
    pattern = {
        "eventName": ["INSERT"],
        "dynamodb": {"NewImage": {"pk": {"S": [{"prefix": "wake#"}]}}},
    }
    add(
        "Events",
        "Lambda::EventSourceMapping",
        FunctionName=function,
        EventSourceArn=attr("Connections", "StreamArn"),
        StartingPosition="TRIM_HORIZON",
        BatchSize=10,
        MaximumRetryAttempts=2,
        MaximumRecordAgeInSeconds=60,
        FilterCriteria={"Filters": [{"Pattern": json.dumps(pattern)}]},
    )
    uri = "arn:${AWS::Partition}:apigateway:${AWS::Region}:lambda:path/2015-03-31/"
    add(
        "Integration",
        "ApiGatewayV2::Integration",
        ApiId=api,
        IntegrationType="AWS_PROXY",
        IntegrationMethod="POST",
        IntegrationUri=sub(uri + "functions/${Handler.Arn}/invocations"),
    )
    for label in ("Connect", "Disconnect"):
        route = "$" + label.lower()
        add(
            label + "Permission",
            "Lambda::Permission",
            Action="lambda:InvokeFunction",
            Principal="apigateway.amazonaws.com",
            FunctionName=function,
            SourceArn=sub(invoke + route),
        )
        add(
            label,
            "ApiGatewayV2::Route",
            ApiId=api,
            RouteKey=route,
            AuthorizationType="NONE",
            Target=sub("integrations/${Integration}"),
        )
    add(
        "Stage",
        "ApiGatewayV2::Stage",
        ApiId=api,
        StageName="live",
        AutoDeploy=True,
        DefaultRouteSettings={
            "ThrottlingBurstLimit": 25,
            "ThrottlingRateLimit": 10,
            "DataTraceEnabled": False,
        },
    )
    resources["Stage"]["DependsOn"] = [
        "Connect",
        "Disconnect",
        "ConnectPermission",
        "DisconnectPermission",
    ]
    write = allow("dynamodb:PutItem", attr("Connections", "Arn"))
    write["Condition"] = {
        "ForAllValues:StringLike": {"dynamodb:LeadingKeys": ["ticket#*", "wake#*"]}
    }
    add(
        "Publisher",
        "IAM::Policy",
        PolicyName=sub("Publish-${Socket}"),
        Roles=[{"Ref": "RuntimeRoleName"}],
        PolicyDocument=policy(write),
    )
    return {
        "AWSTemplateFormatVersion": "2010-09-09",
        "Parameters": {
            "PortalOrigin": {"Type": "String", "AllowedPattern": r"https://[a-zA-Z0-9.-]+"},
            "RuntimeRoleName": {"Type": "String", "AllowedPattern": r"[\w+=,.@-]{1,64}"},
        },
        "Resources": resources,
        "Outputs": {
            "MessageSocketApiId": {"Value": api},
            "PublisherTableArn": {"Value": attr("Connections", "Arn")},
        },
    }


if __name__ == "__main__":
    print(json.dumps(template(), indent=2))
